"""Ownership guards for saved and ephemeral private sandboxes."""

from domain.game_state import MultiplayerGameSummary
from domain.ids import DELETED_ACCOUNT_ID
from fastapi import Depends, HTTPException, Request, status
from runtime_mode import guest_seats_allowed
from security.auth import AuthUser, get_current_user
from security.creator import is_creator
from storage.store import GAME_SUMMARIES, PRIVATE_SANDBOXES, resolve_game
from storage.supabase_codec import is_valid_uuid


def caller_owns_saved_sandbox(
    summary: MultiplayerGameSummary, current_user: AuthUser | None
) -> bool:
    """True when the caller saved this sandbox. Guest sandboxes stay open only in local dev."""
    if is_valid_uuid(summary.creator_id):
        return bool(current_user and is_creator(summary, current_user.user_id))
    if not guest_seats_allowed():
        return False
    cid = (summary.creator_id or "").strip()
    return bool(cid and cid != DELETED_ACCOUNT_ID)


def require_saved_sandbox_owner(game_id: str, current_user: AuthUser | None) -> None:
    """Refuse anyone but its owner on a saved or private sandbox (one player's study board)."""
    if game_id in PRIVATE_SANDBOXES:
        from security.secrecy import require_own_seat

        match_id, seat_power = PRIVATE_SANDBOXES[game_id]
        require_own_seat(match_id, seat_power, current_user)
        return
    summary = GAME_SUMMARIES.get(game_id)
    if summary and summary.is_sandbox and not caller_owns_saved_sandbox(summary, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN if current_user else status.HTTP_401_UNAUTHORIZED,
            detail="This saved sandbox belongs to another player.",
        )


async def saved_sandbox_guard(
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
) -> None:
    """Router dependency: any HTTP route naming a saved sandbox (path or `?game_id=`) is owner-only.

    It runs for every route, so a new endpoint cannot forget the check.
    """
    from security.secrecy import bind_viewer

    bind_viewer(current_user)
    gid = request.path_params.get("game_id") or request.query_params.get("game_id")
    if not gid:
        return
    if gid not in GAME_SUMMARIES:
        try:
            await resolve_game(
                gid
            )  # Loads a saved game's summary; the route reports a missing one.
        except HTTPException:
            return
    if gid in PRIVATE_SANDBOXES and (
        request.url.path.startswith("/api/history") or request.url.path == "/api/sandbox/exit"
    ):
        return
    require_saved_sandbox_owner(gid, current_user)
