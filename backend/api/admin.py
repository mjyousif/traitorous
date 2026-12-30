"""FastAPI router for creator and administrator game manipulation endpoints."""

import os
import time
from datetime import UTC, datetime

from api.admin_utils import (
    keep_match_fields,
    record_admin_history_and_log,
    reset_phase_state,
    resolve_admin_actor,
    restore_admin_snapshot,
)
from domain.game_state import (
    PHASES_BY_SEASON,
    GameState,
    MultiplayerGameSummary,
)
from domain.ids import DEFAULT_MAP_ID
from domain.press import PressEventKind
from domain.requests import (
    AdminAcknowledgeRequest,
    AdminRollbackRequest,
    AdminSetTurnRequest,
    AdminStatusResponse,
    SeedScenarioRequest,
)
from engine.order_utils import (
    refresh_diagnostics_and_simulation,
    turn_label,
)
from engine.phase_timer import start_phase_clock
from engine.topology.registry import get_topology
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from runtime_mode import is_hosted, is_local_dev
from scenarios.presets import SCENARIO_IDS, build_scenario, build_scenario_history
from security.auth import AuthUser, get_current_user
from security.creator import is_creator
from security.deps import require_game_viewer, require_host_access
from security.passcode import client_address
from security.secrecy import (
    caller_holds_seat,
    require_saved_sandbox_owner,
)
from services.order_guards import reject_if_not_started
from services.press_events import emit_press_event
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
    GAME_SUMMARIES,
    GAMES,
    cache_loaded_game,
    check_game_capacity,
    clear_ephemeral_sandboxes_for,
    is_multiplayer_match,
    load_saved_game,
    persist_game,
    sync_summary,
)
from storage.supabase_codec import is_valid_uuid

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
    gid = req.game_id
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
    newly_seeded_throwaway = gid not in GAME_SUMMARIES
    if newly_seeded_throwaway:
        # A seeded board is a throwaway sandbox. Without a summary it would count as a match with
        # no seats or owner, which nobody may enter. It is not persisted.
        GAME_SUMMARIES[gid] = MultiplayerGameSummary(
            game_id=gid,
            name=f"Seeded {req.scenario_id}",
            map_id=new_game.map_id,
            status="active",
            created_at=datetime.now(UTC).isoformat(),
            creator_id="guest",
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
    request: Request,
    game_id: str = Query(),
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    """Check creator/admin privileges and rollback history depth for the given game."""
    viewer = await require_game_viewer(
        game_id, current_user, x_passcode, client=client_address(request)
    )
    gid = viewer.game.game_id
    entries = await list_phase_entries(gid)
    _, summary = viewer.reverify()

    if not summary or summary.is_sandbox:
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
    visible_creator_id = (
        summary.creator_id if caller_is_creator or not is_valid_uuid(summary.creator_id) else None
    )

    return AdminStatusResponse(
        is_creator=caller_is_creator,
        can_rollback=len(entries) > 0,
        history_count=len(entries),
        history_entries=entries if caller_is_creator else [],
        creator_id=visible_creator_id,
    )


@router.post(
    "/api/admin/rollback",
    response_model=GameState,
    summary="Rollback Turn Snapshot",
    description="Roll back to the previous turn snapshot in history (creator only).",
)
async def admin_rollback_turn(
    req: AdminRollbackRequest | None = None,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    """Roll back to the previous turn snapshot in history (Creator Only)."""
    host = await require_host_access(game_id, current_user)
    gid = host.game.game_id
    actor_id = resolve_admin_actor(gid, current_user)
    await ensure_profile_loaded(actor_id)
    async with host.locked() as (game, _):
        reject_if_not_started(game)

        history_stack = await ensure_history_loaded(gid)
        game, _ = host.reverify()
        if not history_stack:
            raise HTTPException(
                status_code=400, detail="No previous turn snapshots in history to roll back to."
            )

        idx = (
            req.snapshot_index if req and req.snapshot_index is not None else len(history_stack) - 1
        )
        if idx < 0 or idx >= len(history_stack):
            raise HTTPException(status_code=400, detail=f"Invalid rollback snapshot index {idx}.")

        prev_state = history_stack[idx].model_copy(deep=True)
        truncate_phases_from(gid, idx)
        current = GAMES.get(gid)

        if prev_state.phase == "Admin":
            restore_admin_snapshot(prev_state)

        prev_state.finalized_powers = []
        prev_state.draw_proposal = None
        keep_match_fields(prev_state, current)
        if current and current.timer:
            prev_state.timer = current.timer
            start_phase_clock(prev_state, timer_players(prev_state), time.time())

        if not prev_state.turn_history and current and current.turn_history:
            prev_state.turn_history = list(current.turn_history)
        summary_line = f"[ADMIN OVERRIDE] Rolled back turn to {turn_label(prev_state)} Phase."
        if current and current.admin_log:
            prev_state.admin_log = list(current.admin_log)
        from api.admin_utils import append_admin_log_sync
        from engine.order_utils import bump_revisions

        append_admin_log_sync(prev_state, [summary_line], actor_id)
        if current is not None:
            bump_revisions(prev_state, current)
        else:
            prev_state.state_revision = max(prev_state.state_revision, 1) + 1
            prev_state.board_revision = max(prev_state.board_revision, 1) + 1

        clear_ephemeral_sandboxes_for(gid)
        refresh_diagnostics_and_simulation(prev_state)
        GAMES[gid] = prev_state
    await publish_game_state(prev_state, refresh=False, lobby=True)
    await emit_press_event(
        prev_state,
        PressEventKind.ADMIN_ACTION,
        body=summary_line.removeprefix("[ADMIN OVERRIDE] ").strip(),
        event_data={"action": "rollback"},
    )
    return host.sanitize_state()


@router.post(
    "/api/admin/set-turn",
    response_model=GameState,
    summary="Set Season & Phase",
    description="Arbitrarily adjust season, year, or phase (creator only).",
)
async def admin_set_turn(
    req: AdminSetTurnRequest,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    """Arbitrarily adjust season, year, or phase (Creator Only)."""
    host = await require_host_access(game_id, current_user)
    gid = host.game.game_id
    actor_id = resolve_admin_actor(gid, current_user)
    await ensure_profile_loaded(actor_id)
    async with host.locked() as (game, _):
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
                status_code=400,
                detail=f"Invalid phase '{req.phase}'. Must be one of {valid_phases}.",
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
        game.finalized_powers = []
        game.draw_proposal = None
        game.unit_losses = []
        reset_phase_state(game)
        clear_ephemeral_sandboxes_for(gid)
        if game.timer:
            start_phase_clock(game, timer_players(game), time.time())
        summary_line = f"[ADMIN OVERRIDE] Adjusted game clock to {turn_label(game)} Phase."
        game.turn_history.insert(0, summary_line)
        refresh_diagnostics_and_simulation(game)
        await record_admin_history_and_log(
            gid,
            before_state,
            game,
            [summary_line],
            actor_id=actor_id,
            publish=False,
        )
    await publish_game_state(game, refresh=False, lobby=True)
    await emit_press_event(
        game,
        PressEventKind.ADMIN_ACTION,
        body=summary_line.removeprefix("[ADMIN OVERRIDE] ").strip(),
        event_data={"action": "set_turn"},
    )
    return host.sanitize_state()


@router.post(
    "/api/admin/acknowledge",
    summary="Acknowledge Admin Actions",
    description="Mark admin action log entries as acknowledged for the current player.",
)
async def acknowledge_admin_actions(
    request: Request,
    req: AdminAcknowledgeRequest | None = None,
    game_id: str = Query(),
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    """Persist per-player dismissal of admin action warning modals."""
    viewer = await require_game_viewer(
        game_id, current_user, x_passcode, client=client_address(request)
    )
    game = viewer.game
    gid = game.game_id

    # Who is acknowledging comes from the token, and from the seats that token holds. A body
    # field naming another user, email or power is never believed: it would dismiss that
    # player's warning for them. A caller without a token is a guest, who can only speak for a
    # seat claimed without an account.
    summary = viewer.summary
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
