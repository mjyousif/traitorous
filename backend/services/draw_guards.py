"""Request guards for draws: refuse a draw outside a live match, or among powers that cannot
share one. They raise `HTTPException`, so they live here rather than in the pure rules engine
(`engine/draws.py`)."""

from domain.board import PowerId
from domain.game_state import GameState, MultiplayerGameSummary
from engine.draws import draw_problem
from engine.game_over import is_game_over
from engine.topology.registry import get_topology
from fastapi import HTTPException, status


def require_draw_table(game: GameState, summary: MultiplayerGameSummary) -> None:
    """Refuse a draw anywhere but a live multiplayer match still being played."""
    if is_game_over(game):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The game is over.")
    if summary.is_sandbox or summary.is_draft or summary.status != "active":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A draw can only be proposed in a multiplayer match being played.",
        )


def require_drawable(
    game: GameState, summary: MultiplayerGameSummary, powers: list[PowerId]
) -> list[PowerId]:
    """The draw's members in map order, or 422 if they cannot share one."""
    problem = draw_problem(game, summary, powers)
    if problem:
        raise HTTPException(status_code=422, detail=problem)
    order = list(get_topology(game.map_id).powers)
    return sorted(set(powers), key=order.index)
