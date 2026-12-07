"""FastAPI router for creator and administrator game manipulation endpoints."""

import os
import time
from datetime import datetime, timezone

from api.admin_utils import (
    create_admin_log_entry,
    record_admin_history_and_log,
    resolve_admin_actor,
)
from domain.game_state import (
    PHASES_BY_SEASON,
    GameState,
    MultiplayerGameSummary,
)
from domain.ids import DEFAULT_MAP_ID
from domain.requests import (
    AdminAcknowledgeRequest,
    AdminRollbackRequest,
    AdminSetTurnRequest,
    AdminStatusResponse,
    SeedScenarioRequest,
)
from engine.order_utils import (
    create_default_orders,
    refresh_diagnostics_and_simulation,
    turn_label,
)
from engine.phase_timer import start_phase_clock
from engine.topology.registry import get_topology
from fastapi import APIRouter, Depends, HTTPException, Query, status
from runtime_mode import is_hosted, is_local_dev
from scenarios.presets import SCENARIO_IDS, build_scenario, build_scenario_history
from security.auth import AuthUser, get_current_user
from security.creator import is_creator
from security.secrecy import (
    caller_holds_seat,
    require_saved_sandbox_owner,
    sanitize_game_state_for_viewer,
    verify_admin_access,
    viewer_ack_ids,
    viewer_power_for,
    with_sanitized_admin_log,
)
from services.order_guards import reject_if_not_started
from services.turn_service import publish_game_state, timer_players
from storage import supabase
from storage.phases import (
    ensure_history_loaded,
    list_phase_entries,
    replace_all_phases,
    truncate_phases_from,
)
from storage.profiles import ensure_profile_loaded
from storage.store import (
    DEFAULT_GAME_ID,
    GAME_SUMMARIES,
    GAMES,
    cache_loaded_game,
    check_game_capacity,
    clear_ephemeral_sandboxes_for,
    is_multiplayer_match,
    load_saved_game,
    persist_game,
    resolve_game,
    sync_summary,
)

router = APIRouter(tags=["Administrator & Creator Controls"])


def is_test_seed_enabled() -> bool:
    """Permit the test seed endpoint only on a developer's machine or in automated test runs.

    `ENVIRONMENT=development|test` or `ENABLE_TEST_SEED_ENDPOINT=1` opens it, but never on Cloud
    Run or under `ENVIRONMENT=production` (`runtime_mode`), whatever else is set.
    """
    if is_hosted():
        return False
    return is_local_dev() or os.getenv("ENABLE_TEST_SEED_ENDPOINT", "").lower() in ("1", "true")


@router.post(
    "/api/test/seed",
    response_model=GameState,
    tags=["Developer & Testing Utilities"],
    summary="Seed Test Scenario",
    description="Seed game state deterministically for LLM-driven E2E tests and local developer verification (development only).",
)
async def seed_test_scenario(
    req: SeedScenarioRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    """Seed game state for LLM-driven E2E tests and local developer verification."""
    if not is_test_seed_enabled():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Test seed endpoint is disabled. It runs only locally, with ENVIRONMENT=development|test or ENABLE_TEST_SEED_ENDPOINT=1.",
        )
    target_map_id = (req.map_id or DEFAULT_MAP_ID).strip()
    if target_map_id == DEFAULT_MAP_ID and req.scenario_id not in SCENARIO_IDS:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown scenario '{req.scenario_id}'. Available: {sorted(SCENARIO_IDS)}",
        )
    gid = req.game_id or DEFAULT_GAME_ID
    if gid not in GAMES and supabase.is_persistence_enabled():
        loaded = await load_saved_game(gid)
        if loaded is not None:
            cache_loaded_game(gid, loaded)
    # The game id is in the body, which `saved_sandbox_guard` does not read, so check it here.
    require_saved_sandbox_owner(gid, current_user)
    if is_multiplayer_match(gid):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cannot seed over a multiplayer match.",
        )
    if gid not in GAMES:
        check_game_capacity()
    clear_ephemeral_sandboxes_for(gid)
    replace_all_phases(
        gid, build_scenario_history(req.scenario_id, gid) if target_map_id == DEFAULT_MAP_ID else []
    )
    new_game = build_scenario(req.scenario_id, req.active_power, gid, map_id=target_map_id)
    if gid in GAMES:
        new_game.state_revision = GAMES[gid].state_revision + 1
        new_game.board_revision = GAMES[gid].board_revision + 1
    GAMES[gid] = new_game
    newly_seeded_throwaway = gid != DEFAULT_GAME_ID and gid not in GAME_SUMMARIES
    if newly_seeded_throwaway:
        # A seeded board is a throwaway sandbox. Without a summary it would count as a match with
        # no seats or owner, which nobody may enter. It is not persisted.
        GAME_SUMMARIES[gid] = MultiplayerGameSummary(
            game_id=gid,
            name=f"Seeded {req.scenario_id}",
            map_id=new_game.map_id,
            status="active",
            created_at=datetime.now(timezone.utc).isoformat(),
            is_sandbox=True,
            is_draft=True,
        )
        sync_summary(gid)
    await publish_game_state(
        GAMES[gid],
        refresh=False,
        lobby=True,
        persist=not newly_seeded_throwaway and gid in GAME_SUMMARIES,
    )
    return GAMES[gid]


@router.get(
    "/api/admin/status",
    response_model=AdminStatusResponse,
    summary="Get Admin Status",
    description="Check creator/admin privileges and rollback history depth for the given game.",
)
async def get_admin_status(
    game_id: str | None = Query(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    """Check creator/admin privileges and rollback history depth for the given game."""
    gid = game_id or DEFAULT_GAME_ID
    summary = GAME_SUMMARIES.get(gid)
    if gid not in GAMES and supabase.is_persistence_enabled():
        try:
            loaded = await load_saved_game(gid)
            if loaded is not None:
                cache_loaded_game(gid, loaded)
                summary = GAME_SUMMARIES.get(gid)
        except HTTPException:
            pass
    entries = await list_phase_entries(gid)

    if gid == DEFAULT_GAME_ID or not summary or summary.is_sandbox:
        return AdminStatusResponse(
            is_creator=True,
            can_rollback=len(entries) > 0,
            history_count=len(entries),
            history_entries=entries,
            creator_id=summary.creator_id if summary else "guest",
        )

    # Only the verified token says who is asking: a header or body field never does.
    user_id = current_user.user_id if current_user else None

    caller_is_creator = is_creator(summary, user_id)

    return AdminStatusResponse(
        is_creator=caller_is_creator,
        can_rollback=len(entries) > 0,
        history_count=len(entries),
        history_entries=entries if caller_is_creator else [],
        creator_id=summary.creator_id,
    )


@router.post(
    "/api/admin/rollback",
    response_model=GameState,
    summary="Rollback Turn Snapshot",
    description="Roll back to the previous turn snapshot in history (creator only).",
)
async def admin_rollback_turn(
    req: AdminRollbackRequest | None = None,
    game_id: str | None = Query(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    """Roll back to the previous turn snapshot in history (Creator Only)."""
    gid = game_id or DEFAULT_GAME_ID
    reject_if_not_started(await resolve_game(gid))
    verify_admin_access(gid, current_user)

    history_stack = await ensure_history_loaded(gid)
    if not history_stack:
        raise HTTPException(
            status_code=400, detail="No previous turn snapshots in history to roll back to."
        )

    idx = req.snapshot_index if req and req.snapshot_index is not None else len(history_stack) - 1
    if idx < 0 or idx >= len(history_stack):
        raise HTTPException(status_code=400, detail=f"Invalid rollback snapshot index {idx}.")

    prev_state = history_stack[idx].model_copy(deep=True)
    truncate_phases_from(gid, idx)
    current = GAMES.get(gid)

    if prev_state.phase == "Admin":
        valid_phases = PHASES_BY_SEASON.get(prev_state.season, ["Movement"])
        next_p = (
            prev_state.admin_resolution.next_phase
            if prev_state.admin_resolution
            and prev_state.admin_resolution.next_phase in valid_phases
            else valid_phases[0]
        )
        prev_state.phase = next_p
        prev_state.orders = create_default_orders(
            prev_state.units, prev_state.phase, prev_state.builds
        )
        prev_state.admin_resolution = None

    prev_state.finalized_powers = []
    if current:
        # The host's clock lengths and the match's rules are match settings, not part of the
        # turn being rolled back.
        prev_state.timer_settings = current.timer_settings.model_copy(deep=True)
        prev_state.rules = current.rules.model_copy(deep=True)
    if current and current.timer:
        prev_state.timer = current.timer
        start_phase_clock(prev_state, timer_players(prev_state), time.time())

    if not prev_state.turn_history and current and current.turn_history:
        prev_state.turn_history = list(current.turn_history)
    summary_line = f"[ADMIN OVERRIDE] Rolled back turn to {turn_label(prev_state)} Phase."
    prev_state.turn_history.insert(0, summary_line)

    actor_id = resolve_admin_actor(gid, current_user)
    await ensure_profile_loaded(actor_id)
    if current and current.admin_log:
        prev_state.admin_log = list(current.admin_log)
    prev_state.admin_log.append(
        create_admin_log_entry(
            gid,
            season=prev_state.season,
            year=prev_state.year,
            phase=prev_state.phase,
            summary_lines=[summary_line],
            actor_id=actor_id,
        )
    )
    prev_state.state_revision = (
        max(prev_state.state_revision, current.state_revision if current else 1) + 1
    )
    prev_state.board_revision = (
        max(prev_state.board_revision, current.board_revision if current else 1) + 1
    )

    clear_ephemeral_sandboxes_for(gid)
    GAMES[gid] = prev_state
    await publish_game_state(prev_state, lobby=True)
    return with_sanitized_admin_log(prev_state, current_user)


@router.post(
    "/api/admin/set-turn",
    response_model=GameState,
    summary="Set Season & Phase",
    description="Arbitrarily adjust season, year, or phase (creator only).",
)
async def admin_set_turn(
    req: AdminSetTurnRequest,
    game_id: str | None = Query(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    """Arbitrarily adjust season, year, or phase (Creator Only)."""
    gid = game_id or DEFAULT_GAME_ID
    game = await resolve_game(gid)
    verify_admin_access(gid, current_user)
    reject_if_not_started(game)

    valid_seasons = ["Spring", "Fall", "Winter"]
    valid_phases = ["Movement", "Retreats", "Adjustments"]
    if req.season not in valid_seasons:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid season '{req.season}'. Must be one of {valid_seasons}.",
        )
    if req.phase not in valid_phases:
        raise HTTPException(
            status_code=400, detail=f"Invalid phase '{req.phase}'. Must be one of {valid_phases}."
        )
    if req.phase not in PHASES_BY_SEASON[req.season]:
        raise HTTPException(status_code=400, detail=f"{req.season} has no {req.phase} phase.")
    topo = get_topology(game.map_id)
    if req.year < topo.start_year:
        raise HTTPException(status_code=400, detail=f"Year must be {topo.start_year} or later.")

    before_state = game.model_copy(deep=True)
    game.season = req.season
    game.year = req.year
    game.phase = req.phase
    clear_ephemeral_sandboxes_for(gid)
    if game.timer:
        start_phase_clock(game, timer_players(game), time.time())
    summary_line = f"[ADMIN OVERRIDE] Adjusted game clock to {turn_label(game)} Phase."
    game.turn_history.insert(0, summary_line)
    refresh_diagnostics_and_simulation(game)

    actor_id = resolve_admin_actor(gid, current_user)
    await ensure_profile_loaded(actor_id)
    await record_admin_history_and_log(
        gid,
        before_state,
        game,
        [summary_line],
        actor_id=actor_id,
    )
    return sanitize_game_state_for_viewer(
        game,
        viewer_power_for(gid, current_user),
        viewer_ack_ids(current_user),
    )


@router.post(
    "/api/admin/acknowledge",
    summary="Acknowledge Admin Actions",
    description="Mark admin action log entries as acknowledged for the current player.",
)
async def acknowledge_admin_actions(
    req: AdminAcknowledgeRequest | None = None,
    game_id: str | None = Query(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    """Persist per-player dismissal of admin action warning modals."""
    gid = game_id or DEFAULT_GAME_ID
    game = await resolve_game(gid)

    # Who is acknowledging comes from the token, and from the seats that token holds. A body
    # field naming another user, email or power is never believed: it would dismiss that
    # player's warning for them. A caller without a token is a guest, who can only speak for a
    # seat claimed without an account.
    summary = GAME_SUMMARIES.get(gid)
    named_power = req.power if req else None
    if current_user:
        ack_id = current_user.user_id
        extra_ids: list[str] = [ack_id]
        if summary:
            for p_key, part in summary.participants.items():
                if caller_holds_seat(summary, part.power, current_user) and p_key not in extra_ids:
                    extra_ids.append(p_key)
    elif named_power and caller_holds_seat(summary, named_power, None):
        ack_id = named_power
        extra_ids = [ack_id]
    else:
        ack_id = "guest"
        extra_ids = [ack_id]

    target_ids = set(req.entry_ids) if (req and req.entry_ids is not None) else None
    changed = False
    for entry in game.admin_log:
        if target_ids is None or entry.id in target_ids:
            for ident in extra_ids:
                if ident and ident not in entry.acknowledged_by:
                    entry.acknowledged_by.append(ident)
                    changed = True

    if changed:
        await persist_game(gid)

    return {"ok": True, "acknowledged_by": ack_id}
