from typing import Any

from domain.board import PowerId, ProvinceInfo, Unit, UnitType, validate_power_id
from domain.game_state import GameState
from domain.orders import Order, OrderType
from engine.adjudicator.resolver import (
    adjudicate_turn,
    compute_current_builds,
    create_diplomacy_game,
)
from engine.game_over import is_game_over
from engine.reachability import compute_unit_options
from engine.topology.registry import get_topology
from engine.validator.orchestrator import validate_orders


def normalize_unit_order(order: Order, unit: Unit) -> Order:
    """A copy of `order` whose power, unit type and origin come from the unit it is for, never
    from what the client claimed. An army's order carries no target coast."""
    updated = order.model_copy()
    updated.power = unit.power
    updated.unit_type = unit.unit_type
    updated.origin = unit.province
    updated.origin_coast = unit.coast
    if unit.unit_type == UnitType.ARMY:
        updated.target_coast = None
    return updated


def fleet_coast(unit_type: UnitType, province: ProvinceInfo, requested: str | None) -> str | None:
    """Return the coast a unit stands on. Only a fleet on a split-coast province has one."""
    if unit_type != UnitType.FLEET or not province.coasts:
        return None
    return requested if requested in province.coasts else province.coasts[0]


def default_build_slot(power: PowerId, home: str) -> Order:
    """A home center with no decision yet. Nothing is built unless the player orders it."""
    return Order(
        unit_id=f"BUILD_{power}_{home}",
        power=power,
        unit_type=UnitType.ARMY,
        origin=home,
        origin_coast=None,
        order_type=OrderType.WAIVE,
        is_explicit=False,
    )


def create_default_orders(
    units: list[Unit],
    phase: str = "Movement",
    builds: dict[str, Any] | None = None,
) -> dict[str, Order]:
    """Return what every unit does if nobody orders it."""
    orders: dict[str, Order] = {}
    if phase == "Retreats":
        for u in units:
            orders[u.id] = Order(
                unit_id=u.id,
                power=u.power,
                unit_type=u.unit_type,
                origin=u.province,
                origin_coast=u.coast,
                order_type=OrderType.DISBAND if u.is_dislodged else OrderType.HOLD,
                is_explicit=not u.is_dislodged,
            )
        return orders

    if phase == "Adjustments":
        for u in units:
            p_count = (builds or {}).get(u.power, {}).get("count", 0)
            orders[u.id] = Order(
                unit_id=u.id,
                power=u.power,
                unit_type=u.unit_type,
                origin=u.province,
                origin_coast=u.coast,
                order_type=OrderType.HOLD,
                is_explicit=(p_count >= 0),
            )
        if builds:
            for p_name, b_info in builds.items():
                if b_info.get("count", 0) > 0:
                    for h in b_info.get("homes", []):
                        slot = default_build_slot(validate_power_id(p_name), h)
                        orders[slot.unit_id] = slot
        return orders

    for u in units:
        orders[u.id] = Order(
            unit_id=u.id,
            power=u.power,
            unit_type=u.unit_type,
            origin=u.province,
            origin_coast=u.coast,
            order_type=OrderType.HOLD,
            is_explicit=False,
        )
    return orders


def confirm_orders(game: GameState, power: PowerId) -> None:
    """Finalizing: every order the power let stand counts as chosen, except in a winter it still
    owes disbands. The game picks those itself, so a unit nobody spoke for is not kept by choice
    (#983)."""
    own = [o for o in game.orders.values() if o.power == power]
    count = (game.builds or {}).get(power, {}).get("count", 0) if game.phase == "Adjustments" else 0
    picked = sum(o.order_type == OrderType.DISBAND for o in own)
    disbands_left = count < 0 and picked < -count
    for order in own:
        if not (disbands_left and order.order_type == OrderType.HOLD):
            order.is_explicit = True


def recompute_phase_metadata(
    game: GameState, topology: Any | None = None, *, force_retreats: bool = False
) -> Any:
    """Recompute `game.builds` / `game.retreats` for `game.phase` and return the topology."""
    topo = topology or get_topology(game.map_id)
    if game.phase == "Adjustments":
        game.builds = compute_current_builds(game.units, game.ownership, game.year, topology=topo)
        game.retreats = None
    elif game.phase == "Retreats":
        game.builds = None
        if force_retreats or not game.retreats:
            r_game = create_diplomacy_game(
                game.units, game.ownership, game.season, game.year, "Retreats", topology=topo
            )
            game.retreats = r_game.get_state().get("retreats", {})
    else:
        game.builds = None
        game.retreats = None
    return topo


def bump_revisions(target: GameState, *others: GameState | None) -> None:
    """Advance `state_revision` and `board_revision` past `target` and every state in `others`."""
    states = [target, *(s for s in others if s is not None)]
    target.state_revision = max(s.state_revision for s in states) + 1
    target.board_revision = max(s.board_revision for s in states) + 1


def refresh_diagnostics_and_simulation(game: GameState) -> None:
    """Re-run real-time tactical validation and non-destructive turn simulation."""
    if is_game_over(game):
        game.builds = None
        game.retreats = None
        game.issues = []
        game.unit_options = {}
        game.preview = None
        return

    topo = recompute_phase_metadata(game)
    if game.phase == "Adjustments" and game.builds:
        for p_name, b_info in game.builds.items():
            if b_info.get("count", 0) > 0:
                for h in b_info.get("homes", []):
                    slot = default_build_slot(validate_power_id(p_name), h)
                    game.orders.setdefault(slot.unit_id, slot)

    game.issues = validate_orders(
        game.units,
        game.orders,
        include_unassigned_warnings=False,
        phase=game.phase,
        builds=game.builds,
        retreats=game.retreats,
        topology=topo,
        year=game.year,
    )
    game.preview = adjudicate_turn(
        game.units,
        game.orders,
        game.ownership,
        game.season,
        game.year,
        game.phase,
        retreats=game.retreats,
        topology=topo,
    )
    game.unit_options = compute_unit_options(
        game.units, game.orders, game.phase, retreats=game.retreats, topology=topo
    )


def put_into_civil_disorder(game: GameState, power: PowerId) -> None:
    """Put a power into civil disorder."""
    for u in game.units:
        if u.power == power:
            game.orders[u.id] = Order(
                unit_id=u.id,
                power=power,
                unit_type=u.unit_type,
                origin=u.province,
                origin_coast=u.coast,
                order_type=OrderType.DISBAND if u.is_dislodged else OrderType.HOLD,
                is_explicit=False,
            )
    if game.phase == "Adjustments":
        for o in list(game.orders.values()):
            if o.power == power and o.order_type == OrderType.BUILD:
                o.order_type = OrderType.WAIVE
                o.is_explicit = False


def reset_foreign_orders(game: GameState, power: PowerId) -> None:
    """Reset all foreign orders to default holds/disbands/waives."""
    defaults = create_default_orders(game.units, game.phase, game.builds)
    for u_id, default_order in defaults.items():
        if default_order.power != power:
            game.orders[u_id] = default_order


def get_required_finalizing_powers(game: GameState, summary: Any | None) -> list[PowerId]:
    """Determine which powers must finalize before auto-adjudication occurs in multiplayer.

    `summary` is the game's `MultiplayerGameSummary` (or None), passed in so the rules never read
    the store; `services.readiness.everyone_is_ready` looks it up."""
    if not summary or getattr(summary, "is_sandbox", False):
        return []

    claimed_powers: list[PowerId] = []
    for part in summary.participants.values():
        if part.power not in game.surrendered_powers:
            claimed_powers.append(part.power)

    if not claimed_powers:
        return []

    if game.phase == "Movement":
        powers_with_units = {u.power for u in game.units}
        return [p for p in claimed_powers if p in powers_with_units]

    elif game.phase == "Retreats":
        dislodged_powers = {u.power for u in game.units if u.is_dislodged}
        if game.retreats:
            for p_str, r_opts in game.retreats.items():
                if r_opts:
                    try:
                        dislodged_powers.add(validate_power_id(p_str))
                    except ValueError:
                        pass
        return [p for p in claimed_powers if p in dislodged_powers]

    elif game.phase == "Adjustments":
        adj_powers: set[PowerId] = set()
        if game.builds:
            for p_str, b_dict in game.builds.items():
                count = b_dict.get("count", 0) if isinstance(b_dict, dict) else 0
                if count < 0 or (count > 0 and b_dict.get("homes")):
                    try:
                        adj_powers.add(validate_power_id(p_str))
                    except ValueError:
                        pass
        return [p for p in claimed_powers if p in adj_powers]

    return claimed_powers


def _parse_build_slot(slot_id: str) -> tuple[str, str] | None:
    if not slot_id.startswith("BUILD_"):
        return None
    rest = slot_id.removeprefix("BUILD_")
    if "_" not in rest:
        return None
    pwr, prov = rest.rsplit("_", 1)
    return pwr, prov


def build_slot_province(slot_id: str) -> str | None:
    """The home centre a build slot (`BUILD_<POWER>_<PROVINCE>`) is for."""
    parsed = _parse_build_slot(slot_id)
    return (parsed[1] or None) if parsed else None


def build_slot_power(slot_id: str) -> PowerId | None:
    """The power a build slot (`BUILD_<POWER>_<PROVINCE>`) belongs to, whatever an order claims."""
    parsed = _parse_build_slot(slot_id)
    if not parsed:
        return None
    try:
        return validate_power_id(parsed[0])
    except ValueError:
        return None


def turn_label(game: GameState) -> str:
    """Human-readable label for a game's current turn (e.g. 'Spring 1901 Movement')."""
    return f"{game.season} {game.year} {game.phase}"


def next_picked_seq(orders: dict[str, Order], power: PowerId) -> int:
    """Return the next monotonic per-power pick sequence for Winter Adjustments LRU capping."""
    return max((o.picked_seq for o in orders.values() if o.power == power), default=0) + 1


def cap_adjustment_orders(game: GameState, power: PowerId) -> list[Order]:
    """Enforce Winter Adjustments DISBAND and BUILD caps for `power`, reverting the least
    recently chosen excess picks (non-explicit first, then lowest `picked_seq`)."""
    if game.phase != "Adjustments":
        return []

    b_info = (game.builds or {}).get(power, {})
    count = b_info.get("count", 0)
    homes = b_info.get("homes", [])
    reverted: list[Order] = []

    max_disbands = abs(count) if count < 0 else 0
    disbands = [
        game.orders[u.id]
        for u in game.units
        if u.power == power
        and u.id in game.orders
        and game.orders[u.id].order_type == OrderType.DISBAND
    ]
    if len(disbands) > max_disbands:
        disbands.sort(key=lambda o: (o.is_explicit, o.picked_seq))
        for o in disbands[: len(disbands) - max_disbands]:
            o.order_type = OrderType.HOLD
            o.is_explicit = False
            o.picked_seq = 0
            reverted.append(o)

    max_builds = min(count, len(homes)) if count > 0 and homes else 0
    unit_ids = {u.id for u in game.units}
    seen_build_ids: set[str] = set()
    builds: list[Order] = []
    for h in homes:
        slot_id = f"BUILD_{power}_{h}"
        ord_obj = game.orders.get(slot_id)
        if ord_obj is not None and ord_obj.order_type == OrderType.BUILD:
            builds.append(ord_obj)
            seen_build_ids.add(slot_id)
    for ord_key, ord_obj in game.orders.items():
        if (
            ord_key not in unit_ids
            and ord_key not in seen_build_ids
            and ord_key.startswith("BUILD_")
            and ord_obj.power == power
            and ord_obj.order_type == OrderType.BUILD
        ):
            builds.append(ord_obj)
            seen_build_ids.add(ord_key)
    if len(builds) > max_builds:
        builds.sort(key=lambda o: (o.is_explicit, o.picked_seq))
        for o in builds[: len(builds) - max_builds]:
            o.order_type = OrderType.WAIVE
            o.is_explicit = False
            o.picked_seq = 0
            reverted.append(o)

    return reverted
