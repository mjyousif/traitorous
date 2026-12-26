"""Filing a board as a saved sandbox (`saved_<id>`) owned by one account.

Both the lobby's New Sandbox (a fresh standard board) and Save Sandbox to Account (a copy of the
board on screen) end here, so a saved sandbox is always made the same way.
"""

import uuid
from datetime import UTC, datetime

from domain.board import PowerId
from domain.game_state import GameParticipant, GameState, MultiplayerGameSummary
from domain.ids import DEFAULT_MAP_ID
from domain.requests import NewSandboxRequest
from engine.topology.registry import get_topology
from fastapi import HTTPException
from scenarios.presets import build_scenario
from security.auth import AuthUser
from security.map_access import require_map_read_access
from security.secrecy import sanitize_summary_for_viewer
from services.game_setup import leave_out_inactive_powers
from storage import map_store
from storage.phases import replace_all_phases
from storage.profiles import ensure_profile_loaded, resolve_display_name
from storage.store import (
    GAME_SUMMARIES,
    GAMES,
    SANDBOX_CHECKPOINTS,
    check_game_capacity,
    persist_game,
)
from ws.connection_manager import broadcast_lobby_update

# The power a new sandbox opens on, as the default board does.
NEW_SANDBOX_POWER = "FRANCE"


def new_saved_sandbox_id() -> str:
    return f"saved_{uuid.uuid4().hex[:8]}"


def fresh_sandbox_board(
    game_id: str,
    *,
    map_id: str | None = None,
    inactive_powers: list[PowerId] | None = None,
) -> GameState:
    """A fresh starting board, built anew: never a copy of the shared default board."""
    resolved_map_id = map_id or DEFAULT_MAP_ID
    topo = get_topology(resolved_map_id)
    valid_inactive = [p for p in (inactive_powers or []) if p in topo.power_set]
    active = [p for p in topo.powers if p not in valid_inactive]
    if len(active) < 2:
        raise ValueError("At least two countries must be in play.")
    active_power = NEW_SANDBOX_POWER if NEW_SANDBOX_POWER in active else active[0]
    scenario_id = (
        "standard_1901" if resolved_map_id == DEFAULT_MAP_ID else f"{resolved_map_id}_start"
    )
    state = build_scenario(scenario_id, active_power, game_id, map_id=resolved_map_id)
    if valid_inactive:
        state.rules.inactive_powers = list(dict.fromkeys(valid_inactive))
        leave_out_inactive_powers(state)
    return state


async def file_saved_sandbox(
    state: GameState,
    history: list[GameState],
    *,
    name: str,
    owner_id: str,
    display_name: str,
) -> MultiplayerGameSummary:
    """Store `state` (already under its new `saved_` id) as a sandbox owned by `owner_id`."""
    gid = state.game_id
    now_iso = datetime.now(UTC).isoformat()
    state.timer = None
    GAMES[gid] = state
    SANDBOX_CHECKPOINTS[gid] = None
    replace_all_phases(gid, history)

    summary = MultiplayerGameSummary(
        game_id=gid,
        name=name.strip() or f"Saved Tactical Sandbox ({state.season} {state.year})",
        map_id=state.map_id,
        status="active",
        season=state.season,
        year=state.year,
        phase=state.phase,
        created_by="",
        creator_id=owner_id,
        created_at=now_iso,
        participants={
            state.active_power: GameParticipant(
                user_id=owner_id,
                display_name=display_name,
                power=state.active_power,
                joined_at=now_iso,
            )
        },
        finalized_powers=list(state.finalized_powers),
        is_sandbox=True,
        is_draft=False,
    )
    GAME_SUMMARIES[gid] = summary
    await persist_game(gid)
    await broadcast_lobby_update()
    return sanitize_summary_for_viewer(summary)


async def build_new_saved_sandbox(
    req: NewSandboxRequest,
    current_user: AuthUser,
) -> MultiplayerGameSummary:
    """Validate map access and file a fresh Spring 1901 sandbox owned by `current_user`."""
    check_game_capacity()
    target_map_id = (req.map_id or DEFAULT_MAP_ID).strip()
    require_map_read_access(map_store.get_map_store(), target_map_id, current_user)
    await ensure_profile_loaded(current_user.user_id)
    display_name = resolve_display_name(current_user.user_id, fallback=req.display_name)
    gid = new_saved_sandbox_id()
    try:
        board = fresh_sandbox_board(
            gid,
            map_id=target_map_id,
            inactive_powers=req.inactive_powers,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return await file_saved_sandbox(
        board,
        [],
        name=req.name,
        owner_id=current_user.user_id,
        display_name=display_name,
    )


async def save_existing_game_as_sandbox(
    game_id: str,
    *,
    name: str,
    claimed_user_id: str | None,
    claimed_display_name: str | None,
    passcode: str | None,
    current_user: AuthUser | None,
    client: str,
    collect_history,
) -> MultiplayerGameSummary:
    """Resolve seat identity first, re-verify access after profile preload, and promote or clone."""
    from security.secrecy import (
        require_saved_sandbox_owner,
        require_view_access,
        resolve_seat_user,
        sanitize_game_state_for_viewer,
        viewer_power_for,
    )
    from storage.store import resolve_game, sync_summary

    effective_user_id = resolve_seat_user(current_user, claimed_user_id)
    check_game_capacity()
    source_game = await resolve_game(game_id)
    gid = source_game.game_id
    now_iso = datetime.now(UTC).isoformat()

    # A copy shows the board and its history, so it needs the same access as viewing the source.
    require_view_access(gid, current_user, passcode, client=client)
    await ensure_profile_loaded(effective_user_id)
    display_name = resolve_display_name(effective_user_id, fallback=claimed_display_name)

    live_game = GAMES.get(gid)
    if live_game is None:
        raise HTTPException(status_code=404, detail=f"Game '{gid}' not found.")
    require_view_access(gid, current_user, passcode, client=client)
    existing_summary = GAME_SUMMARIES.get(gid)
    if existing_summary and existing_summary.is_sandbox:
        require_saved_sandbox_owner(gid, current_user)
    if existing_summary and existing_summary.is_sandbox and existing_summary.is_draft:
        chosen_name = (
            name.strip()
            or existing_summary.name
            or f"Saved Tactical Sandbox ({live_game.season} {live_game.year})"
        )
        existing_summary.name = chosen_name
        existing_summary.is_draft = False
        existing_summary.creator_id = effective_user_id
        existing_summary.created_by = ""
        existing_summary.participants = {
            live_game.active_power: GameParticipant(
                user_id=effective_user_id,
                display_name=display_name,
                power=live_game.active_power,
                joined_at=now_iso,
            )
        }
        sync_summary(gid)
        await persist_game(gid)
        await broadcast_lobby_update()
        return sanitize_summary_for_viewer(existing_summary)

    history = await collect_history(gid)
    live_game = GAMES.get(gid)
    if live_game is None:
        raise HTTPException(status_code=404, detail=f"Game '{gid}' not found.")
    require_view_access(gid, current_user, passcode, client=client)
    live_summary = GAME_SUMMARIES.get(gid)
    if live_summary and live_summary.is_sandbox:
        require_saved_sandbox_owner(gid, current_user)
    visible = sanitize_game_state_for_viewer(
        live_game, viewer_power_for(live_game.game_id, current_user)
    )
    cloned_state = visible.model_copy(deep=True)
    cloned_state.game_id = new_saved_sandbox_id()
    return await file_saved_sandbox(
        cloned_state,
        history,
        name=name,
        owner_id=effective_user_id,
        display_name=display_name,
    )
