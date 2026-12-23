"""Authorization and lifecycle guards for game-level routes."""

from domain.game_state import GameState, MultiplayerGameSummary
from engine.game_over import is_game_over
from fastapi import HTTPException
from security.auth import AuthUser
from security.creator import is_creator
from security.secrecy import require_own_seat
from services.waiting_room import in_waiting_room
from storage.store import GAME_SUMMARIES, PRIVATE_SANDBOXES


def require_can_delete_game(
    game_id: str,
    summary: MultiplayerGameSummary | None,
    game: GameState | None,
    user: AuthUser | None,
    *,
    allow_guest: bool,
) -> None:
    """Enforce ownership and lobby-only deletion rules for `DELETE /api/games/{game_id}`.

    - Private hypothetical copies belong to the parent match's seat holder.
    - Saved and draft sandboxes belong only to their creator.
    - Regular multiplayer games can only be deleted by the host while still in the
      unstarted waiting room (`pregame`), never once players have started playing.
    """
    if game_id in PRIVATE_SANDBOXES:
        match_id, seat_power = PRIVATE_SANDBOXES[game_id]
        if match_id not in GAME_SUMMARIES:
            raise HTTPException(
                status_code=403,
                detail="This sandbox's parent match is unavailable.",
            )
        require_own_seat(match_id, seat_power, user)
        return

    if not summary:
        return

    if summary.creator_id == "guest" and allow_guest:
        pass
    elif not user:
        raise HTTPException(
            status_code=401,
            detail="Authentication required to delete this campaign.",
        )
    elif not is_creator(summary, user.user_id):
        detail = (
            "This saved sandbox belongs to another player."
            if summary.is_sandbox
            else "Only the host can delete this campaign."
        )
        raise HTTPException(status_code=403, detail=detail)

    if not summary.is_sandbox:
        if not in_waiting_room(summary) or (game is not None and is_game_over(game)):
            raise HTTPException(
                status_code=409,
                detail="Only a lobby that has not started can be deleted.",
            )
