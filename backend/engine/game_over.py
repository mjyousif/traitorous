"""Whether a game is over: a solo winner, or a draw its members agreed to.

A game ends one of two ways. `winner` names the power that reached the victory centres;
`draw_powers` names the powers that agreed to share a draw. Either way no further turn resolves,
orders are refused, the clock stops and the game is recorded. Anything that means "the game is
finished" asks `is_game_over`; anything that means "who won" reads `winner` and `draw_powers`.
"""

from typing import Protocol

from domain.board import PowerId


class _HasResult(Protocol):
    winner: PowerId | None
    draw_powers: list[PowerId]


def is_game_over(game: _HasResult) -> bool:
    """True once `game` (a `GameState` or its summary) has a winner or an agreed draw."""
    return bool(game.winner or game.draw_powers)


def result_key(game: _HasResult) -> tuple[PowerId | None, tuple[PowerId, ...]]:
    """How the game ended, for cache keys: changes whenever the result does."""
    return (game.winner, tuple(game.draw_powers))


def shares_result(game: _HasResult, power: PowerId) -> bool:
    """Whether `power` won the game outright or is one of the powers sharing its draw."""
    return game.winner == power or power in game.draw_powers
