"""Draws: proposing, accepting and declining a draw shared by powers holding most centres.

The rules are in `engine/draws.py` and the request guards in `services/draw_guards.py`. The caller's power always comes from their own seat: the
`power` a request names only picks among the caller's seats (`caller_holds_seat`).
"""

from domain.board import PowerId
from domain.game_state import GameState, MultiplayerGameSummary
from domain.requests import DrawProposeRequest, DrawResponseRequest
from engine.draws import (
    active_proposal,
    conclude_draw,
    draw_problem,
    open_proposal,
    withdraw_proposal,
)
from fastapi import APIRouter, Depends, HTTPException, status
from security.auth import AuthUser, get_current_user
from security.secrecy import caller_holds_seat, sanitize_game_state_for_viewer, viewer_power_for
from services.draw_guards import require_draw_table, require_drawable
from services.turn_service import publish_game_state
from storage.completed_stats import record_completion
from storage.store import (
    adjudication_lock,
    clear_ephemeral_sandboxes_for,
    resolve_game_with_summary,
)

router = APIRouter(tags=["Draws"])


def _require_seat(
    summary: MultiplayerGameSummary, power: PowerId, current_user: AuthUser | None
) -> None:
    if not caller_holds_seat(summary, power, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"You do not hold {power}'s seat in this match.",
        )


def _view(game: GameState, power: PowerId, current_user: AuthUser | None) -> GameState:
    return sanitize_game_state_for_viewer(game, viewer_power_for(game.game_id, current_user, power))


def _member_proposal(game: GameState, power: PowerId):
    proposal = active_proposal(game)
    if proposal is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="No draw is proposed.")
    if power not in proposal.powers:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"{power} is not part of the proposed draw.",
        )
    return proposal


@router.post(
    "/api/games/{game_id}/draw/propose",
    response_model=GameState,
    summary="Propose a Draw",
)
async def propose_draw(
    game_id: str,
    req: DrawProposeRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    game, summary = await resolve_game_with_summary(game_id)
    _require_seat(summary, req.power, current_user)
    async with adjudication_lock(game.game_id):
        require_draw_table(game, summary)
        if active_proposal(game) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A draw is already proposed. Accept or decline it first.",
            )
        powers = require_drawable(game, summary, [req.power, *req.powers])
        open_proposal(game, req.power, powers)
        await publish_game_state(game, refresh=False, bump_revision=True)
    return _view(game, req.power, current_user)


@router.post(
    "/api/games/{game_id}/draw/accept",
    response_model=GameState,
    summary="Accept the Proposed Draw",
)
async def accept_draw(
    game_id: str,
    req: DrawResponseRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    game, summary = await resolve_game_with_summary(game_id)
    _require_seat(summary, req.power, current_user)
    async with adjudication_lock(game.game_id):
        require_draw_table(game, summary)
        proposal = _member_proposal(game, req.power)
        if req.power not in proposal.accepted:
            proposal.accepted.append(req.power)
        if any(p not in proposal.accepted for p in proposal.powers):
            await publish_game_state(game, refresh=False, bump_revision=True)
            return _view(game, req.power, current_user)

        # Everyone has accepted: the coalition must still hold its majority and its seats.
        problem = draw_problem(game, summary, proposal.powers)
        if problem:
            game.draw_proposal = None
            await publish_game_state(game, refresh=False, bump_revision=True)
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"The draw no longer holds and was withdrawn: {problem}",
            )
        conclude_draw(game, summary, proposal.powers)
        # Stored once, like a solo win (best effort).
        await record_completion(game)
        clear_ephemeral_sandboxes_for(game.game_id)
        await publish_game_state(game, lobby=True)
    return _view(game, req.power, current_user)


@router.post(
    "/api/games/{game_id}/draw/decline",
    response_model=GameState,
    summary="Decline the Proposed Draw",
)
async def decline_draw(
    game_id: str,
    req: DrawResponseRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    game, summary = await resolve_game_with_summary(game_id)
    _require_seat(summary, req.power, current_user)
    async with adjudication_lock(game.game_id):
        require_draw_table(game, summary)
        _member_proposal(game, req.power)
        withdraw_proposal(game, req.power)
        await publish_game_state(game, refresh=False, bump_revision=True)
    return _view(game, req.power, current_user)
