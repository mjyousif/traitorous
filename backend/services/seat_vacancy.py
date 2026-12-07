"""What happens to a power whose player is gone from a live match (leaving or deleting an account)."""

from domain.board import PowerId
from domain.game_state import GameState
from engine.draws import drop_member as drop_draw_member
from engine.order_utils import put_into_civil_disorder


def put_vacated_powers_into_civil_disorder(game: GameState, powers: list[PowerId]) -> None:
    """Unfinalize each vacated power, put its units into civil disorder and drop it from a draw.

    The caller has already removed the seats from the summary; this only touches the board.
    """
    for power in powers:
        if power in game.finalized_powers:
            game.finalized_powers.remove(power)
        put_into_civil_disorder(game, power)
        drop_draw_member(game, power)
        game.turn_history.append(
            f"The envoy of {power} has vacated their seat and left the campaign. Imperial units stand in Civil Disorder."
        )
