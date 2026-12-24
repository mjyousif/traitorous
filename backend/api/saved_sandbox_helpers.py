"""Filing a board as a saved sandbox (`saved_<id>`) owned by one account.

Both the lobby's New Sandbox (a fresh standard board) and Save Sandbox to Account (a copy of the
board on screen) end here, so a saved sandbox is always made the same way.
"""

import uuid
from datetime import UTC, datetime

from domain.board import PowerId
from domain.game_state import GameParticipant, GameState, MultiplayerGameSummary
from domain.ids import DEFAULT_MAP_ID
from engine.topology.registry import get_topology
from scenarios.presets import build_scenario
from security.secrecy import sanitize_summary_for_viewer
from services.game_setup import leave_out_inactive_powers
from storage.phases import replace_all_phases
from storage.store import GAME_SUMMARIES, GAMES, SANDBOX_CHECKPOINTS, persist_game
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
