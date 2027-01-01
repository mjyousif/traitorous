"""Whether a game is over: a winner, or a shared draw.

A game ends one of two ways. `winner` names the power that reached the victory centers, or had
the most when the end year ran out; `draw_powers` names the powers that share a draw, by agreement
or tied at the end year (`GameState.end_year_reached` tells them apart). Either way no further turn resolves,
orders are refused, the clock stops and the game is recorded. Anything that means "the game is
finished" asks `is_game_over`; anything that means "who won" reads `winner` and `draw_powers`.
"""

from typing import Protocol

from domain.board import PowerId


class _HasResult(Protocol):
    winner: PowerId | None
    draw_powers: list[PowerId]


def is_game_over(game: _HasResult) -> bool:
    """True once `game` (a `GameState` or its summary) has a winner or a shared draw."""
    return bool(game.winner or game.draw_powers)


def result_key(game: _HasResult) -> tuple[PowerId | None, tuple[PowerId, ...]]:
    """How the game ended, for cache keys: changes whenever the result does."""
    return (game.winner, tuple(game.draw_powers))
