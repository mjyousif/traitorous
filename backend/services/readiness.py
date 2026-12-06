"""Whether a live match has everyone it waits for: the store's summary says who holds a seat,
and the rules (`engine.order_utils.get_required_finalizing_powers`) say who must still act."""

from domain.game_state import GameState
from engine.game_over import is_game_over
from engine.order_utils import get_required_finalizing_powers
from storage.store import GAME_SUMMARIES


def everyone_is_ready(game: GameState) -> bool:
    """True when a live multiplayer match has nobody left to wait for."""
    summary = GAME_SUMMARIES.get(game.game_id)
    if not summary or summary.is_sandbox or summary.status != "active" or is_game_over(game):
        return False
    required = get_required_finalizing_powers(game, summary)
    if required:
        return all(p in game.finalized_powers for p in required)
    return game.phase != "Movement"
