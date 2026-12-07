"""The shared default board is read-only outside local development.

Every visitor opens the same default board (`DEFAULT_GAME_ID`): it has no seats and no owner, so
the seat and admin checks let anyone change it. On a developer's machine that is the point (the
dev sandbox and the E2E scenarios drive it). Anywhere else one visitor could change the board
everyone else sees, so every write naming it is refused here, a router dependency on every HTTP
route, and a new route cannot forget the check.
"""

import inspect

from domain.ids import DEFAULT_GAME_ID
from fastapi import HTTPException, Request, status
from runtime_mode import is_local_dev

_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def _takes_a_game(request: Request) -> bool:
    """True when the matched route names a game with `game_id` (a missing one means the default)."""
    endpoint = request.scope.get("endpoint")
    if endpoint is None:
        return False
    try:
        return "game_id" in inspect.signature(endpoint).parameters
    except (TypeError, ValueError):
        return False


def names_shared_board(request: Request) -> bool:
    """True when the request is aimed at the shared default board."""
    if not _takes_a_game(request):
        return False
    gid = request.path_params.get("game_id") or request.query_params.get("game_id")
    return (gid or DEFAULT_GAME_ID) == DEFAULT_GAME_ID


def shared_board_guard(request: Request) -> None:
    """Router dependency: refuse any write to the shared default board unless in local dev mode."""
    if request.method in _SAFE_METHODS or is_local_dev():
        return
    if names_shared_board(request):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The shared default board is read-only. Start a New Sandbox from the lobby.",
        )
