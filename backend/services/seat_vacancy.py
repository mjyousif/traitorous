"""What happens to a power whose player is gone from a live match (leaving or deleting an account)."""

from datetime import UTC, datetime

from domain.board import PowerId
from domain.game_state import GameParticipant, GameState, MultiplayerGameSummary
from engine.draws import drop_member as drop_draw_member
from engine.order_utils import put_into_civil_disorder
from storage.store import PRIVATE_SANDBOXES, evict_game


def is_surrender_banned(summary: MultiplayerGameSummary, user_id: str) -> bool:
    """True when `user_id` has an unlifted surrender in this match and may not take any seat."""
    return any(
        p.user_id == user_id and p.ban_lifted_at is None for p in summary.surrendered_participants
    )


def evict_seat_private_sandboxes(game_id: str, power: PowerId) -> None:
    """Delete ephemeral Hypothetical Mode copies (`sbx_*`) belonging to a surrendered seat."""
    for sandbox_id, (match_id, sbx_power) in list(PRIVATE_SANDBOXES.items()):
        if match_id == game_id and sbx_power == power:
            evict_game(sandbox_id)


def record_surrender_participant(
    summary: MultiplayerGameSummary, part: GameParticipant, power: PowerId
) -> None:
    """Record a player's surrender on `summary.surrendered_participants`, freeing the seat."""
    now_iso = datetime.now(UTC).isoformat()
    existing_record = next(
        (
            sp
            for sp in summary.surrendered_participants
            if sp.user_id == part.user_id and sp.power == power
        ),
        None,
    )
    if existing_record is not None:
        existing_record.surrendered = True
        existing_record.surrendered_at = now_iso
        existing_record.ban_lifted_at = None
    else:
        summary.surrendered_participants.append(
            part.model_copy(
                update={
                    "surrendered": True,
                    "surrendered_at": now_iso,
                    "ban_lifted_at": None,
                }
            )
        )
    del summary.participants[power]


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
