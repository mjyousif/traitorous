"""The waiting room's host controls: starting the match and removing a player (issue #292).

Claiming and leaving a seat in the waiting room go through `api/seats.py`, as in a started match.
The rules (when Start opens, who stays out, who becomes host) are in `services/waiting_room.py`.
"""

import time

from domain.game_state import ClockMode, GameState, MultiplayerGameSummary
from domain.requests import GameBootstrapResponse, StartGameRequest
from engine.phase_timer import start_phase_clock
from fastapi import APIRouter, Depends, HTTPException
from security.auth import AuthUser, get_current_user
from security.deps import HostAccess, require_host_access
from services import waiting_room
from services.turn_service import publish_game_state, refresh_timer, timer_players
from storage.press import delete_press

router = APIRouter(tags=["Lobby & Match Management"])


async def _hosted_waiting_room(
    game_id: str, current_user: AuthUser | None, guest_user_id: str | None
) -> HostAccess:
    """The match, once the caller is shown to be its host and it is still in its waiting room."""
    host = await require_host_access(
        game_id,
        current_user,
        guest_user_id=guest_user_id,
        allow_sandbox=False,
        allow_guest_host=True,
        sandbox_error_detail="A sandbox has no waiting room.",
    )
    if not waiting_room.in_waiting_room(host.summary):
        raise HTTPException(status_code=409, detail="This game has already started.")
    return host


def _response(
    game: GameState, summary: MultiplayerGameSummary, current_user: AuthUser | None
) -> GameBootstrapResponse:
    from api.admin_utils import bootstrap_response

    return bootstrap_response(game, summary, current_user)


@router.post(
    "/api/games/{game_id}/start",
    response_model=GameBootstrapResponse,
    summary="Start Game",
    description=(
        "The host opens the board for everyone. Refused with 409 until the game's start rule "
        "is met (`GameRules.start_unlock`: two players, or every country taken; a full pool in a "
        "game whose countries are drawn, which Start then deals out at random). The waiting "
        "room's chat becomes the game's public press; under the `none` press rule it is deleted "
        "(503 if the saved chat cannot be deleted)."
    ),
)
async def start_game(
    game_id: str,
    req: StartGameRequest | None = None,
    current_user: AuthUser | None = Depends(get_current_user),
):
    host = await _hosted_waiting_room(game_id, current_user, req.user_id if req else None)
    if host.summary is None:
        raise HTTPException(status_code=403, detail="Only the host can do this.")

    async with host.locked() as (game, summary):
        if summary is None:
            raise HTTPException(status_code=403, detail="Only the host can do this.")
        if not waiting_room.in_waiting_room(summary):
            raise HTTPException(status_code=409, detail="This game has already started.")
        if problem := waiting_room.start_problem(summary):
            raise HTTPException(status_code=409, detail=problem)
        if not game.rules.any_press_allowed():
            # The waiting room's chat becomes the game's public press, except in a match with no
            # press, where it ends here—only once the lock guarantees the start will proceed.
            if not await delete_press(game.game_id):
                raise HTTPException(
                    status_code=503,
                    detail="The game could not be started right now. Please try again shortly.",
                )
            game, summary = host.reverify()
            if summary is None:
                raise HTTPException(status_code=403, detail="Only the host can do this.")
            if not waiting_room.in_waiting_room(summary):
                raise HTTPException(status_code=409, detail="This game has already started.")
            if problem := waiting_room.start_problem(summary):
                raise HTTPException(status_code=409, detail=problem)
        if waiting_room.draw_pending(summary):
            waiting_room.draw_countries(summary)
        summary.status = "active"
        # The clock starts with the game, unless the host chose no clock (#436).
        if game.timer_settings.mode == ClockMode.OFF:
            refresh_timer(game)
        else:
            start_phase_clock(game, timer_players(game), time.time())
        game.state_revision += 1
    await publish_game_state(game, lobby=True, bump_revision=False)
    return _response(game, summary, current_user)
