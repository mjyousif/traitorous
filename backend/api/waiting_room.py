"""The waiting room's host controls: starting the match and removing a player (issue #292).

Claiming and leaving a seat in the waiting room go through `api/seats.py`, as in a started match.
The rules (when Start opens, who stays out, who becomes host) are in `services/waiting_room.py`.
"""

import time

from domain.game_state import ClockMode, GameState, MultiplayerGameSummary
from domain.requests import GameBootstrapResponse, RemovePlayerRequest, StartGameRequest
from engine.phase_timer import start_phase_clock
from engine.topology.registry import get_topology
from fastapi import APIRouter, Depends, HTTPException
from security.auth import AuthUser, get_current_user
from security.creator import is_creator
from security.secrecy import (
    resolve_seat_user,
    sanitize_game_state_for_viewer,
    sanitize_summary_for_viewer,
    viewer_power_for,
)
from services import waiting_room
from services.turn_service import publish_game_state, refresh_timer, timer_players
from storage.press import delete_press
from storage.store import resolve_game_with_summary

router = APIRouter(tags=["Lobby & Match Management"])


async def _hosted_waiting_room(
    game_id: str, current_user: AuthUser | None, guest_user_id: str | None
) -> tuple[GameState, MultiplayerGameSummary]:
    """The match, once the caller is shown to be its host and it is still in its waiting room."""
    game, summary = await resolve_game_with_summary(game_id)
    if summary.is_sandbox:
        raise HTTPException(status_code=409, detail="A sandbox has no waiting room.")
    caller = resolve_seat_user(current_user, guest_user_id)
    if not is_creator(summary, caller):
        raise HTTPException(status_code=403, detail="Only the host can do this.")
    if not waiting_room.in_waiting_room(summary):
        raise HTTPException(status_code=409, detail="This game has already started.")
    return game, summary


def _response(
    game: GameState, summary: MultiplayerGameSummary, current_user: AuthUser | None
) -> GameBootstrapResponse:
    return GameBootstrapResponse(
        state=sanitize_game_state_for_viewer(game, viewer_power_for(game.game_id, current_user)),
        provinces=get_topology(game.map_id).provinces,
        summary=sanitize_summary_for_viewer(summary),
    )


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
    game, summary = await _hosted_waiting_room(game_id, current_user, req.user_id if req else None)
    if problem := waiting_room.start_problem(summary):
        raise HTTPException(status_code=409, detail=problem)
    if not game.rules.any_press_allowed():
        # The waiting room's chat becomes the game's public press, except in a match with no
        # press, where it ends here.
        if not await delete_press(game.game_id):
            raise HTTPException(
                status_code=503,
                detail="The game could not be started right now. Please try again shortly.",
            )
        if not waiting_room.in_waiting_room(summary):
            raise HTTPException(status_code=409, detail="This game has already started.")

    if waiting_room.draw_pending(summary):
        waiting_room.draw_countries(summary)
    summary.status = "active"
    summary.lobby_removals.clear()
    # The clock starts with the game, unless the host chose no clock (#436).
    if game.timer_settings.mode == ClockMode.OFF:
        refresh_timer(game)
    else:
        start_phase_clock(game, timer_players(game), time.time())
    await publish_game_state(game, lobby=True, bump_revision=True)
    return _response(game, summary, current_user)


@router.post(
    "/api/games/{game_id}/remove-player",
    response_model=GameBootstrapResponse,
    summary="Remove Player from Waiting Room",
    description=(
        "The host frees another player's seat before the start. A player removed a second "
        "time cannot rejoin until the game starts."
    ),
)
async def remove_player(
    game_id: str,
    req: RemovePlayerRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    game, summary = await _hosted_waiting_room(game_id, current_user, req.user_id)
    seat = summary.participants.get(req.power)
    if seat is None:
        raise HTTPException(status_code=404, detail=f"Nobody holds {req.power}'s seat.")
    if is_creator(summary, seat.user_id):
        raise HTTPException(status_code=400, detail="The host cannot remove their own seat.")

    del summary.participants[req.power]
    waiting_room.record_removal(summary, seat.user_id)
    await publish_game_state(game, lobby=True, bump_revision=True)
    return _response(game, summary, current_user)
