"""Shared registration helper for seeded scenario and local-dev campaigns."""

from domain.board import PowerId
from domain.game_state import GameParticipant, GameState, MultiplayerGameSummary
from storage.phases import replace_all_phases, set_loaded_phase_state
from storage.store import GAME_SUMMARIES, GAMES, SANDBOX_CHECKPOINTS


def register_seeded_game(
    game_id: str,
    state: GameState,
    *,
    name: str,
    status: str,
    creator_id: str,
    created_at: str,
    participants: dict[PowerId, GameParticipant],
    history: list[GameState] | None = None,
    is_sandbox: bool = False,
) -> MultiplayerGameSummary:
    """Install a seeded `GameState`, its history, and a non-aliasing `MultiplayerGameSummary`."""
    GAMES[game_id] = state
    SANDBOX_CHECKPOINTS[game_id] = None
    if history:
        replace_all_phases(game_id, history)
    else:
        set_loaded_phase_state(game_id, phase_count=0, history=[])
    summary = MultiplayerGameSummary(
        game_id=game_id,
        name=name,
        map_id=state.map_id,
        status=status,
        season=state.season,
        year=state.year,
        phase=state.phase,
        created_by="",
        creator_id=creator_id,
        created_at=created_at,
        participants=participants,
        finalized_powers=list(state.finalized_powers),
        is_sandbox=is_sandbox,
    )
    GAME_SUMMARIES[game_id] = summary
    return summary
