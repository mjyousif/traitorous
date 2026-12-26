"""Helpers for admin action audit logging, history consolidation, and diff generation."""

import copy
import uuid
from collections.abc import Collection
from datetime import UTC, datetime

from domain.board import PowerId, Unit, UnitType
from domain.game_state import (
    PHASES_BY_SEASON,
    AdminActionLogEntry,
    GameState,
    MultiplayerGameSummary,
)
from domain.orders import Order, OrderType, SimulationResult
from domain.requests import GameBootstrapResponse
from engine.order_utils import (
    bump_revisions,
    create_default_orders,
    put_into_civil_disorder,
    recompute_phase_metadata,
)
from engine.topology.registry import get_topology
from fastapi import HTTPException
from security.auth import AuthUser
from security.secrecy import (
    sanitize_game_state_for_viewer,
    sanitize_summary_for_viewer,
    viewer_power_for,
)
from services.turn_service import publish_game_state
from storage.phases import (
    append_resolved_phase,
    ensure_history_loaded,
    upsert_phase_at,
)
from storage.profiles import ensure_profile_loaded, participant_name_for_id, resolve_display_name
from storage.store import (
    GAME_SUMMARIES,
    clear_ephemeral_sandboxes_for,
)
from storage.supabase_codec import is_valid_uuid


def resolve_admin_actor(
    game_id: str,
    current_user: AuthUser | None,
) -> str | None:
    """Return `actor_id` for an admin action from the verified token or recorded creator_id.

    The actor is whoever the verified token names. Nothing a client puts in a header or the body
    can name another. With no token (only a sandbox reaches an admin route without one) the
    actor falls back to the game's recorded `creator_id`.
    """
    summary = GAME_SUMMARIES.get(game_id)
    return (current_user.user_id if current_user else None) or (
        summary.creator_id if summary else None
    )


# Fields that belong to the live match rather than to any one turn: the host's clock lengths, the
# match's rules, and the players' surrenders. A rollback or a new scenario replaces the board,
# never these.
MATCH_FIELDS_KEPT_ON_ROLLBACK = ("timer_settings", "rules", "surrendered_powers")


def keep_match_fields(restored: GameState, current: GameState | None) -> None:
    """Carry the live match's fields onto a restored turn or rebuilt board, and keep surrendered
    powers in Civil Disorder so the new board does not hand them orders back."""
    if current:
        for field in MATCH_FIELDS_KEPT_ON_ROLLBACK:
            setattr(restored, field, copy.deepcopy(getattr(current, field)))
    for power in restored.surrendered_powers:
        put_into_civil_disorder(restored, power)


def reset_phase_state(state: GameState) -> None:
    """Recompute builds/retreats for ``state.phase`` and reset orders to phase defaults."""
    recompute_phase_metadata(state, force_retreats=True)
    state.orders = create_default_orders(state.units, state.phase, state.builds)


def restore_admin_snapshot(state: GameState) -> None:
    """Restore an ``Admin`` history snapshot to its recorded target turn and phase."""
    res = state.admin_resolution
    if res:
        if res.next_season in PHASES_BY_SEASON:
            state.season = res.next_season
        if res.next_year is not None:
            state.year = res.next_year
    valid_phases = PHASES_BY_SEASON.get(state.season, ["Movement"])
    state.phase = res.next_phase if res and res.next_phase in valid_phases else valid_phases[0]
    reset_phase_state(state)
    state.admin_resolution = None


def compute_admin_orders(
    baseline_units: list[Unit],
    current_units: list[Unit],
    fallback_orders: dict[str, Order] | None = None,
) -> dict[str, Order]:
    """Compute orders representing created (BUILD), deleted (DISBAND), and moved (MOVE) units.

    Reuses the standard Diplomacy order representations so that map layers (BuildTokensLayer,
    UnitToken disband banners, OrderArrowsLayer) clearly indicate what the admin changed.
    """
    baseline_by_id = {u.id: u for u in baseline_units}
    current_by_id = {u.id: u for u in current_units}
    orders: dict[str, Order] = {}

    # 1. Units present in baseline but deleted in current state -> DISBAND
    for u in baseline_units:
        if u.id not in current_by_id:
            orders[u.id] = Order(
                unit_id=u.id,
                power=u.power,
                unit_type=u.unit_type,
                origin=u.province,
                origin_coast=u.coast,
                order_type=OrderType.DISBAND,
                is_explicit=True,
            )

    # 2. Units created in current state that were not in baseline -> BUILD
    for u in current_units:
        if u.id not in baseline_by_id:
            build_id = f"BUILD_{u.power}_{u.province}"
            orders[build_id] = Order(
                unit_id=build_id,
                power=u.power,
                unit_type=u.unit_type,
                origin=u.province,
                origin_coast=u.coast,
                order_type=OrderType.BUILD,
                is_explicit=True,
            )

    # 3. Units present in both: check if moved or modified, otherwise retain hold/existing
    for u in current_units:
        if u.id in baseline_by_id:
            bu = baseline_by_id[u.id]
            if bu.power != u.power or bu.unit_type != u.unit_type:
                orders[bu.id] = Order(
                    unit_id=bu.id,
                    power=bu.power,
                    unit_type=bu.unit_type,
                    origin=bu.province,
                    origin_coast=bu.coast,
                    order_type=OrderType.DISBAND,
                    is_explicit=True,
                )
                build_id = f"BUILD_{u.power}_{u.province}"
                orders[build_id] = Order(
                    unit_id=build_id,
                    power=u.power,
                    unit_type=u.unit_type,
                    origin=u.province,
                    origin_coast=u.coast,
                    order_type=OrderType.BUILD,
                    is_explicit=True,
                )
            elif bu.province != u.province or bu.coast != u.coast:
                orders[u.id] = Order(
                    unit_id=u.id,
                    power=u.power,
                    unit_type=u.unit_type,
                    origin=bu.province,
                    origin_coast=bu.coast,
                    target=u.province,
                    target_coast=u.coast,
                    order_type=OrderType.MOVE,
                    is_explicit=True,
                )
            else:
                existing = fallback_orders.get(u.id) if fallback_orders else None
                orders[u.id] = existing or Order(
                    unit_id=u.id,
                    power=u.power,
                    unit_type=u.unit_type,
                    origin=u.province,
                    origin_coast=u.coast,
                    order_type=OrderType.HOLD,
                    is_explicit=False,
                )

    return orders


def compute_board_edit_summary(
    before_state: GameState,
    after_units: list[Unit],
    after_ownership: dict[str, PowerId],
    after_orders: dict[str, Order] | None = None,
    *,
    explicit_foreign_order_ids: Collection[str] | None = None,
) -> list[str]:
    """Generate human-readable [ADMIN OVERRIDE] summary lines for a batch board edit."""
    topo = get_topology(before_state.map_id)

    def nation(power: PowerId) -> str:
        identity = topo.power_identities.get(power)
        return identity.short_name if identity else topo.power_name(power)

    def place(prov: str) -> str:
        info = topo.provinces.get(prov)
        return info.name if info else prov

    def piece(unit: Unit) -> str:
        kind = "Army" if unit.unit_type == UnitType.ARMY else "Fleet"
        return f"{nation(unit.power)} {kind}"

    def spot(unit: Unit) -> str:
        return f"{place(unit.province)} ({unit.coast})" if unit.coast else place(unit.province)

    lines: list[str] = []
    before_by_id = {u.id: u for u in before_state.units}
    after_by_id = {u.id: u for u in after_units}

    for bu in before_state.units:
        if bu.id not in after_by_id:
            lines.append(f"[ADMIN OVERRIDE] Destroyed {piece(bu)} in {place(bu.province)}.")

    for u in after_units:
        if u.id not in before_by_id:
            lines.append(f"[ADMIN OVERRIDE] Spawned {piece(u)} at {spot(u)}.")
        else:
            bu = before_by_id[u.id]
            if bu.power != u.power or bu.unit_type != u.unit_type:
                lines.append(
                    f"[ADMIN OVERRIDE] Changed {piece(bu)} in {place(bu.province)} "
                    f"to {piece(u)} in {place(u.province)}."
                )
            elif bu.province != u.province or bu.coast != u.coast:
                lines.append(
                    f"[ADMIN OVERRIDE] Relocated {piece(u)} from {place(bu.province)} to {spot(u)}."
                )

    all_scs = sorted(set(before_state.ownership.keys()) | set(after_ownership.keys()))
    for prov in all_scs:
        prev_owner = before_state.ownership.get(prov)
        new_owner = after_ownership.get(prov)
        if prev_owner != new_owner:
            if new_owner is not None:
                lines.append(
                    f"[ADMIN OVERRIDE] Set ownership of {place(prov)} to {nation(new_owner)}."
                )
            else:
                lines.append(f"[ADMIN OVERRIDE] Reset ownership of {place(prov)} to Neutral.")

    if after_orders:
        always_log = set(explicit_foreign_order_ids or ())
        for uid, order in after_orders.items():
            if uid in before_by_id and uid in after_by_id:
                bu = before_by_id[uid]
                u = after_by_id[uid]
                if (
                    bu.province == u.province
                    and bu.coast == u.coast
                    and bu.power == u.power
                    and bu.unit_type == u.unit_type
                ):
                    if uid in always_log:
                        lines.append(
                            f"[ADMIN OVERRIDE] Updated order for {piece(u)} in {place(u.province)}."
                        )
                        continue
                    prev_order = before_state.orders.get(uid)
                    if prev_order and (
                        prev_order.order_type != order.order_type
                        or prev_order.target != order.target
                        or prev_order.aux_unit_origin != order.aux_unit_origin
                    ):
                        lines.append(
                            f"[ADMIN OVERRIDE] Updated order for {piece(u)} in {place(u.province)}."
                        )

    if not lines:
        lines.append("[ADMIN OVERRIDE] Applied board edit.")
    return lines


def create_admin_log_entry(
    game_id: str,
    season: str,
    year: int,
    phase: str,
    summary_lines: list[str],
    actor_id: str | None = None,
) -> AdminActionLogEntry:
    """Build an AdminActionLogEntry keyed by `actor_id` with the acting admin acknowledged."""
    ack_list: list[str] = [actor_id] if actor_id else ["guest"]

    summary = GAME_SUMMARIES.get(game_id)
    if summary and actor_id:
        for p_key, part in summary.participants.items():
            if part.user_id == actor_id and p_key not in ack_list:
                ack_list.append(p_key)

    if is_valid_uuid(actor_id):
        actor = ""
    else:
        actor = resolve_display_name(
            actor_id,
            fallback=participant_name_for_id(summary, actor_id),
            default="Commander",
        )

    return AdminActionLogEntry(
        id=str(uuid.uuid4()),
        timestamp=datetime.now(UTC).isoformat(),
        actor_id=actor_id,
        actor=actor,
        season=season,
        year=year,
        phase=phase,
        summary_lines=summary_lines,
        acknowledged_by=ack_list,
    )


def bootstrap_response(
    game: GameState,
    summary: MultiplayerGameSummary,
    current_user: AuthUser | None,
    *,
    requested_power: PowerId | None = None,
) -> GameBootstrapResponse:
    """Build a viewer-masked `GameBootstrapResponse` for `current_user`."""
    return GameBootstrapResponse(
        state=sanitize_game_state_for_viewer(
            game, viewer_power_for(game.game_id, current_user, requested_power)
        ),
        provinces=get_topology(game.map_id).provinces,
        summary=sanitize_summary_for_viewer(summary),
    )


def resolve_requested_power(
    raw_power: str | None,
    map_id: str,
    topo: object | None = None,
) -> PowerId | None:
    """Validate an optional `?power=` query parameter against the map's power set (422 on invalid)."""
    from domain.board import validate_power_id

    if raw_power is None:
        return None
    try:
        validated = validate_power_id(raw_power)
    except ValueError as ex:
        raise HTTPException(status_code=422, detail=str(ex)) from ex
    resolved_topo = topo or get_topology(map_id)
    if validated not in resolved_topo.power_set:
        raise HTTPException(
            status_code=422,
            detail=f"Power '{validated}' does not exist on map '{map_id}'.",
        )
    return validated


async def build_admin_log_entry(
    game: GameState,
    summary_lines: list[str],
    current_user: AuthUser | None,
) -> AdminActionLogEntry:
    """Resolve the verified admin actor, warm their profile cache, and build a log entry."""
    actor_id = resolve_admin_actor(game.game_id, current_user)
    await ensure_profile_loaded(actor_id)
    return create_admin_log_entry(
        game.game_id,
        season=game.season,
        year=game.year,
        phase=game.phase,
        summary_lines=summary_lines,
        actor_id=actor_id,
    )


async def append_admin_log(
    game: GameState,
    summary_lines: list[str],
    current_user: AuthUser | None,
    *,
    prepend_history: bool = True,
) -> AdminActionLogEntry:
    """Append an admin log entry (and optionally prepend to `turn_history`)."""
    entry = await build_admin_log_entry(game, summary_lines, current_user)
    game.admin_log.append(entry)
    if prepend_history:
        for line in reversed(summary_lines):
            game.turn_history.insert(0, line)
    return entry


async def log_and_publish_admin_action(
    game: GameState,
    line: str,
    current_user: AuthUser | None,
    *,
    refresh: bool = False,
    bump_revision: bool = True,
) -> GameState:
    """Record an `[ADMIN OVERRIDE]` entry, save/broadcast state, and return the viewer copy."""
    summary_line = line if line.startswith("[ADMIN OVERRIDE]") else f"[ADMIN OVERRIDE] {line}"
    await append_admin_log(game, [summary_line], current_user)
    await publish_game_state(game, refresh=refresh, bump_revision=bump_revision)
    return sanitize_game_state_for_viewer(game, viewer_power_for(game.game_id, current_user))


async def record_admin_history_and_log(
    game_id: str,
    before_state: GameState,
    after_state: GameState,
    summary_lines: list[str],
    actor_id: str | None = None,
) -> None:
    """Record an admin action in the audit log and consolidate into GAME_HISTORY.

    - Increments after_state.state_revision and after_state.board_revision.
    - Appends an AdminActionLogEntry with the actor already acknowledged.
    - Consolidates consecutive admin actions within the same turn window (season + year) into
      a single 'Admin' snapshot retaining pre-admin baseline units and ownership.
    - Computes BUILD/DISBAND/MOVE diff orders so the turn history viewer clearly displays
      created and deleted units using standard Adjustment/Movement UI elements.
    - Marks HISTORY_UNSAVED and persists to Supabase.
    - Broadcasts the update to all connected players.
    """
    bump_revisions(after_state, before_state)

    # 1. Audit log entry
    entry = create_admin_log_entry(
        game_id,
        season=before_state.season,
        year=before_state.year,
        phase=before_state.phase,
        summary_lines=summary_lines,
        actor_id=actor_id,
    )
    after_state.admin_log.append(entry)

    # 2. Consolidation in phase history (no 30-phase cap)
    history = await ensure_history_loaded(game_id)
    is_consecutive_admin = (
        bool(history)
        and history[-1].phase == "Admin"
        and history[-1].season == before_state.season
        and history[-1].year == before_state.year
    )

    if is_consecutive_admin:
        trailing = history[-1]
        if trailing.admin_resolution:
            trailing.admin_resolution.summary.extend(summary_lines)
            trailing.admin_resolution.new_units = copy.deepcopy(after_state.units)
            trailing.admin_resolution.new_ownership = copy.deepcopy(after_state.ownership)
            trailing.admin_resolution.next_season = after_state.season
            trailing.admin_resolution.next_year = after_state.year
            trailing.admin_resolution.next_phase = after_state.phase
            trailing.admin_resolution.builds = copy.deepcopy(after_state.builds)
            trailing.admin_resolution.retreats = copy.deepcopy(after_state.retreats)
            trailing.admin_resolution.winner = after_state.winner
        # Recompute net orders between pre-admin baseline and new outcome
        trailing.orders = compute_admin_orders(trailing.units, after_state.units)
        upsert_phase_at(game_id, len(history) - 1, trailing)
    else:
        admin_snap = before_state.model_copy(
            deep=True,
            update={"preview": None, "admin_resolution": None, "issues": [], "timer": None},
        )
        admin_snap.phase = "Admin"
        admin_snap.orders = compute_admin_orders(before_state.units, after_state.units)
        admin_snap.admin_resolution = SimulationResult(
            resolutions={},
            summary=list(summary_lines),
            new_units=copy.deepcopy(after_state.units),
            new_ownership=copy.deepcopy(after_state.ownership),
            next_season=after_state.season,
            next_year=after_state.year,
            next_phase=after_state.phase,
            builds=copy.deepcopy(after_state.builds),
            retreats=copy.deepcopy(after_state.retreats),
            winner=after_state.winner,
        )
        append_resolved_phase(game_id, admin_snap)

    # 3. Persistence and broadcast
    if (
        before_state.units != after_state.units
        or before_state.ownership != after_state.ownership
        or (before_state.season, before_state.year, before_state.phase)
        != (after_state.season, after_state.year, after_state.phase)
    ):
        clear_ephemeral_sandboxes_for(game_id)
    await publish_game_state(after_state, refresh=False, lobby=True)
