"""FastAPI router for sandbox (war room) mode and scenario loading."""

import uuid

from api.admin_utils import keep_match_fields, restore_admin_snapshot
from domain.board import PowerId
from domain.game_state import GameState
from domain.ids import DEFAULT_MAP_ID
from domain.requests import SandboxRewindRequest, ScenarioRequest, SetPowerRequest
from engine.order_utils import (
    bump_revisions,
    refresh_diagnostics_and_simulation,
    reset_foreign_orders,
)
from engine.topology.registry import get_topology
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from runtime_mode import guest_seats_allowed
from scenarios.presets import SCENARIO_IDS, build_scenario
from security.auth import AuthUser, get_current_user
from security.deps import require_host_access
from security.map_access import require_map_read_access
from security.passcode import client_address
from security.secrecy import (
    caller_holds_seat,
    reject_on_multiplayer_match,
    require_own_seat,
    require_saved_sandbox_owner,
    require_view_access,
    sanitize_admin_log,
    sanitize_game_state_for_viewer,
    viewer_ack_ids,
    viewer_power_for,
    with_sanitized_admin_log,
)
from services.game_setup import leave_out_inactive_powers, prepare_starting_board
from services.order_guards import reject_if_not_started
from services.turn_service import publish_game_state
from storage import map_store
from storage.map_store import InvalidMapAssetError, MapNotFoundError
from storage.phases import (
    ensure_history_loaded,
    replace_all_phases,
    set_loaded_phase_state,
    truncate_phases_from,
)
from storage.store import (
    GAME_HISTORY,
    GAME_SUMMARIES,
    GAMES,
    PRIVATE_SANDBOX_TURNS,
    PRIVATE_SANDBOXES,
    SANDBOX_BRANCHES,
    SANDBOX_CHECKPOINTS,
    SANDBOX_HISTORY_CHECKPOINTS,
    adjudication_lock,
    check_game_capacity,
    clear_ephemeral_sandboxes_for,
    evict_game,
    is_multiplayer_match,
    resolve_game,
)

router = APIRouter(tags=["Sandbox"])


def _reject_live_match_for_sandbox(game_id: str, current_user: AuthUser | None) -> None:
    if is_multiplayer_match(game_id) and current_user is None and not guest_seats_allowed():
        raise HTTPException(
            status_code=401,
            detail="Authentication required.",
        )
    reject_on_multiplayer_match(game_id)


def _populate_private_sandbox(
    sandbox_id: str,
    match: GameState,
    power: PowerId,
    current_user: AuthUser | None,
    *,
    prev_state: GameState | None = None,
) -> GameState:
    sandbox = match.model_copy(deep=True)
    sandbox.admin_log = sanitize_admin_log(match, viewer_ack_ids(current_user))
    sandbox.game_id = sandbox_id
    sandbox.active_power = power
    sandbox.timer = None  # The match keeps the real clock, and a copy must never run out
    if prev_state is not None:
        bump_revisions(sandbox, prev_state)
    reset_foreign_orders(sandbox, power)
    GAMES[sandbox_id] = sandbox
    set_loaded_phase_state(sandbox_id, phase_count=0, history=[])
    PRIVATE_SANDBOXES[sandbox_id] = (match.game_id, power)
    PRIVATE_SANDBOX_TURNS[sandbox_id] = (match.season, match.year, match.phase)
    refresh_diagnostics_and_simulation(sandbox)
    return sandbox


def open_private_sandbox(
    match: GameState,
    power: PowerId,
    current_user: AuthUser | None = None,
) -> GameState:
    """Give a multiplayer seat a private ephemeral sandbox branch for the current turn."""
    match_turn = (match.season, match.year, match.phase)
    for sandbox_id, owner in list(PRIVATE_SANDBOXES.items()):
        if owner == (match.game_id, power):
            existing = GAMES.get(sandbox_id)
            if existing and PRIVATE_SANDBOX_TURNS.get(sandbox_id) == match_turn:
                refresh_diagnostics_and_simulation(existing)
                return with_sanitized_admin_log(existing, current_user)
            evict_game(sandbox_id)

    sandbox_id = f"sbx_{uuid.uuid4().hex[:8]}"
    SANDBOX_CHECKPOINTS[sandbox_id] = None
    return _populate_private_sandbox(sandbox_id, match, power, current_user)


async def close_private_sandbox(sandbox: GameState) -> GameState:
    """Return the real match without mutating it; keep same-turn branch for resume."""
    match_id, _power = PRIVATE_SANDBOXES[sandbox.game_id]
    match = await resolve_game(match_id)
    if PRIVATE_SANDBOX_TURNS.get(sandbox.game_id) != (
        match.season,
        match.year,
        match.phase,
    ):
        evict_game(sandbox.game_id)
    return match


@router.post(
    "/api/sandbox/enter",
    response_model=GameState,
    summary="Enter Sandbox Mode",
    description="Activate Sandbox Mode: creates or resumes an isolated private hypothetical branch for multiplayer matches, or checkpoints a solo game.",
)
async def enter_sandbox_mode(
    req: SetPowerRequest,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    check_game_capacity()
    game = await resolve_game(game_id)
    gid = game.game_id
    if is_multiplayer_match(gid):
        require_own_seat(gid, req.power, current_user)
        reject_if_not_started(game)
        return open_private_sandbox(game, req.power, current_user)

    origin_turn = (game.season, game.year, game.phase)
    real_history = await ensure_history_loaded(gid)
    SANDBOX_CHECKPOINTS[gid] = game.model_copy(deep=True)
    SANDBOX_HISTORY_CHECKPOINTS[gid] = [snap.model_copy(deep=True) for snap in real_history]
    branch = SANDBOX_BRANCHES.get(gid)
    if branch is not None and branch[0] == origin_turn:
        branch_state = branch[1].model_copy(deep=True)
        branch_state.active_power = req.power
        bump_revisions(branch_state, game)
        GAMES[gid] = branch_state
        replace_all_phases(gid, [snap.model_copy(deep=True) for snap in branch[2]])
        game = branch_state
    else:
        SANDBOX_BRANCHES.pop(gid, None)
        game.active_power = req.power
    await publish_game_state(game, persist=False)
    return with_sanitized_admin_log(game, current_user)


@router.post(
    "/api/sandbox/exit",
    response_model=GameState,
    summary="Exit Sandbox Mode",
    description="Exit Hypothetical Mode and restore the real board state and moves (hypothetical changes stay only in the ephemeral branch for this turn).",
)
async def exit_sandbox_mode(
    req: SetPowerRequest,
    request: Request,
    game_id: str = Query(),
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await resolve_game(game_id)
    gid = game.game_id
    if gid in PRIVATE_SANDBOXES:
        match_id, power = PRIVATE_SANDBOXES[gid]
        summary = GAME_SUMMARIES.get(match_id)
        if caller_holds_seat(summary, power, current_user):
            match = await close_private_sandbox(game)
            live_power = viewer_power_for(match_id, current_user, power)
            if live_power is None:
                require_view_access(
                    match_id, current_user, x_passcode, client=client_address(request)
                )
            return sanitize_game_state_for_viewer(match, live_power)
        match = await resolve_game(match_id)
        require_view_access(match_id, current_user, x_passcode, client=client_address(request))
        summary = GAME_SUMMARIES.get(match_id)
        if not summary or power not in summary.participants:
            evict_game(gid)
        return sanitize_game_state_for_viewer(match, viewer_power_for(match_id, current_user))
    _reject_live_match_for_sandbox(gid, current_user)

    checkpoint = SANDBOX_CHECKPOINTS.get(gid)
    if checkpoint is not None:
        origin_turn = (checkpoint.season, checkpoint.year, checkpoint.phase)
        SANDBOX_BRANCHES[gid] = (
            origin_turn,
            game.model_copy(deep=True),
            [snap.model_copy(deep=True) for snap in GAME_HISTORY.get(gid, [])],
        )
        restored = checkpoint.model_copy(deep=True)
        restored.active_power = req.power
        bump_revisions(restored, game)
        GAMES[gid] = restored
        game = restored
        SANDBOX_CHECKPOINTS[gid] = None
        # Turns stepped in the sandbox were hypothetical, so they leave the history with it.
        replace_all_phases(gid, SANDBOX_HISTORY_CHECKPOINTS.pop(gid, GAME_HISTORY.get(gid, [])))
    else:
        reset_foreign_orders(game, req.power)

    await publish_game_state(game, lobby=True)
    return with_sanitized_admin_log(game, current_user)


@router.post(
    "/api/sandbox/clear-foreign",
    response_model=GameState,
    summary="Clear Foreign Pre-Moves",
    description="Reset all hypothetical orders in sandbox mode for powers other than req.power back to default HOLD.",
)
async def clear_foreign_pre_moves(
    req: SetPowerRequest,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await resolve_game(game_id)
    _reject_live_match_for_sandbox(game.game_id, current_user)
    reset_foreign_orders(game, req.power)
    await publish_game_state(game)
    return with_sanitized_admin_log(game, current_user)


@router.post(
    "/api/sandbox/rewind",
    response_model=GameState,
    summary="Rewind Hypothetical or Sandbox Turn",
    description="Rewind a multiplayer Hypothetical Mode branch or a solo/saved sandbox to an earlier turn and discard later turns.",
)
async def rewind_hypothetical_turn(
    req: SandboxRewindRequest,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await resolve_game(game_id)
    gid = game.game_id
    is_private = gid in PRIVATE_SANDBOXES
    if is_private:
        match_id, power = PRIVATE_SANDBOXES[gid]
        require_own_seat(match_id, power, current_user)
    else:
        _reject_live_match_for_sandbox(gid, current_user)
        require_saved_sandbox_owner(gid, current_user)
        reject_if_not_started(game)

    async with adjudication_lock(gid):
        if is_private:
            if gid not in PRIVATE_SANDBOXES:
                raise HTTPException(status_code=404, detail="Hypothetical branch no longer exists.")
            match_id, power = PRIVATE_SANDBOXES[gid]
            require_own_seat(match_id, power, current_user)
        else:
            _reject_live_match_for_sandbox(gid, current_user)
            require_saved_sandbox_owner(gid, current_user)
        current = GAMES.get(gid, game)
        history_stack = (
            GAME_HISTORY.get(gid, []) if is_private else await ensure_history_loaded(gid)
        )
        if not is_private:
            require_saved_sandbox_owner(gid, current_user)
        if req.snapshot_index < 0 or req.snapshot_index >= len(history_stack):
            label = "hypothetical" if is_private else "sandbox"
            raise HTTPException(
                status_code=400,
                detail=f"Invalid {label} snapshot index {req.snapshot_index}.",
            )
        restored = history_stack[req.snapshot_index].model_copy(deep=True)
        truncate_phases_from(gid, req.snapshot_index)
        restored.game_id = gid
        restored.finalized_powers = []
        restored.draw_proposal = None
        if is_private:
            restored.active_power = power
            restored.timer = None
        else:
            if restored.phase == "Admin":
                restore_admin_snapshot(restored)
            keep_match_fields(restored, current)
        restored.admin_log = list(current.admin_log)
        bump_revisions(restored, current)
        GAMES[gid] = restored
        if is_private:
            refresh_diagnostics_and_simulation(restored)
        else:
            clear_ephemeral_sandboxes_for(gid)
            await publish_game_state(restored, lobby=True)
        return with_sanitized_admin_log(restored, current_user)


@router.post(
    "/api/sandbox/reset",
    response_model=GameState,
    summary="Reset Hypothetical Branch",
    description="Discard all hypothetical turns and moves on a multiplayer Hypothetical Mode branch and reset to the live match's current turn.",
)
async def reset_hypothetical_branch(
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await resolve_game(game_id)
    gid = game.game_id
    if gid not in PRIVATE_SANDBOXES:
        if is_multiplayer_match(gid) and current_user is None and not guest_seats_allowed():
            raise HTTPException(status_code=401, detail="Authentication required.")
        raise HTTPException(
            status_code=409,
            detail="Only a multiplayer Hypothetical Mode branch can be reset.",
        )
    match_id, power = PRIVATE_SANDBOXES[gid]
    require_own_seat(match_id, power, current_user)
    await resolve_game(match_id)

    async with adjudication_lock(gid):
        if gid not in PRIVATE_SANDBOXES:
            raise HTTPException(status_code=404, detail="Hypothetical branch no longer exists.")
        match_id, power = PRIVATE_SANDBOXES[gid]
        require_own_seat(match_id, power, current_user)
        match = GAMES.get(match_id)
        if match is None:
            raise HTTPException(status_code=404, detail=f"Match '{match_id}' not found.")
        reject_if_not_started(match)
        current = GAMES.get(gid, game)
        return _populate_private_sandbox(gid, match, power, current_user, prev_state=current)


@router.post(
    "/api/scenario",
    response_model=GameState,
    tags=["Match & Tactical Operations"],
    summary="Load Tactical Scenario",
    description="Reset board state and load a predefined tactical scenario (creator only on live matches).",
)
async def load_scenario(
    req: ScenarioRequest,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    host = await require_host_access(game_id, current_user)
    current = host.game
    gid = current.game_id
    target_map_id = (req.map_id or current.map_id or DEFAULT_MAP_ID).strip()
    require_map_read_access(map_store.get_map_store(), target_map_id, current_user)
    try:
        topo = get_topology(target_map_id)
    except MapNotFoundError as ex:
        raise HTTPException(status_code=404, detail=str(ex)) from ex
    except InvalidMapAssetError as ex:
        raise HTTPException(status_code=400, detail=str(ex)) from ex

    if target_map_id == DEFAULT_MAP_ID and req.scenario_id not in SCENARIO_IDS:
        raise HTTPException(status_code=400, detail=f"Unknown scenario '{req.scenario_id}'.")
    if target_map_id != DEFAULT_MAP_ID and req.scenario_id not in (
        "standard_1901",
        f"{target_map_id}_start",
    ):
        raise HTTPException(status_code=400, detail=f"Unknown scenario '{req.scenario_id}'.")

    async with adjudication_lock(gid):
        current, _ = host.reverify()
        reject_if_not_started(current)
        clear_ephemeral_sandboxes_for(gid)
        replace_all_phases(gid, [])
        power = (
            req.active_power
            if req.active_power in topo.power_set
            else (
                current.active_power if current.active_power in topo.power_set else topo.powers[0]
            )
        )
        new_game = build_scenario(req.scenario_id, power, gid, map_id=target_map_id)
        # The rules, the pace and the players' surrenders belong to the match: a new board keeps them.
        keep_match_fields(new_game, current)
        if req.scenario_id in ("standard_1901", f"{target_map_id}_start"):
            prepare_starting_board(new_game)
        else:
            leave_out_inactive_powers(new_game)
        new_game.state_revision = current.state_revision + 1
        new_game.board_revision = current.board_revision + 1
        GAMES[gid] = new_game
        await publish_game_state(GAMES[gid], refresh=False, lobby=True)
        return host.sanitize_state()
