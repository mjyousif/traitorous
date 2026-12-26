"""Draws: proposing, accepting and declining a draw shared by every power still in the game.

The rules are in `engine/draws.py` and the request guards in `services/draw_guards.py`. The caller's power always comes from their own seat: the
`power` a request names only picks among the caller's seats (`caller_holds_seat`).
"""

import uuid
from datetime import UTC, datetime

from domain.board import PowerId
from domain.game_state import GameState
from domain.press import PressMessage
from domain.requests import DrawProposeRequest, DrawResponseRequest
from engine.draws import (
    active_proposal,
    conclude_draw,
    draw_problem,
    open_proposal,
    remaining_powers,
    withdraw_proposal,
)
from engine.order_utils import turn_label
from engine.topology.registry import get_topology
from fastapi import APIRouter, Depends, HTTPException, status
from security.auth import AuthUser, get_current_user
from security.deps import require_seat_access
from services.draw_guards import require_draw_table, require_drawable
from services.notifications.adjudication import notify_turn_resolved
from services.notifications.feed import record_turn_notices
from services.turn_service import publish_game_state
from storage.completed_stats import record_completion
from storage.press import add_press, next_press_seq, persist_press, press_of
from storage.store import (
    GAME_SUMMARIES,
    clear_ephemeral_sandboxes_for,
)
from storage.supabase import SupabaseUnavailable
from ws.connection_manager import manager

router = APIRouter(tags=["Draws"])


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
    seat_ctx = await require_seat_access(
        game_id,
        req.power,
        current_user,
        allow_sandbox=False,
        sandbox_error_detail="Draws are only available in multiplayer matches.",
    )
    async with seat_ctx.locked() as (game, summary):
        require_draw_table(game, summary)
        if active_proposal(game) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A draw is already proposed. Accept or decline it first.",
            )
        # A draw is unanimous: it is shared by every power still in the game. A client may still
        # name them, but naming fewer is refused rather than quietly widened.
        named = [req.power, *req.powers] if req.powers else remaining_powers(game, summary)
        if req.power not in named:
            named.append(req.power)
        powers = require_drawable(game, summary, named)
        open_proposal(game, req.power, powers)
        game.state_revision += 1
    await publish_game_state(game, refresh=False, bump_revision=False)
    await _announce_draw_in_press(game, req.power, powers, "propose")
    return seat_ctx.sanitize_state()


def _find_proposal_message_id(
    messages: list[PressMessage],
    game: GameState,
    powers: list[PowerId],
    proposer: PowerId | None,
) -> str | None:
    power_set = set(powers)
    for m in reversed(messages):
        if (
            m.draw_powers
            and (m.draw_action in (None, "propose"))
            and set(m.draw_powers) == power_set
            and m.season == game.season
            and m.year == game.year
            and m.phase == game.phase
            and (proposer is None or m.sender == proposer)
        ):
            return m.id
    return None


async def _announce_draw_in_press(
    game: GameState,
    actor: PowerId,
    powers: list[PowerId],
    action: str,
    proposer: PowerId | None = None,
) -> None:
    """Broadcast a private press notification for a draw proposal or response (best-effort)."""
    topo = get_topology(game.map_id)
    try:
        messages = await press_of(game.game_id, all_powers=topo.powers)
    except SupabaseUnavailable:
        return
    reply_to_id = (
        None if action == "propose" else _find_proposal_message_id(messages, game, powers, proposer)
    )
    recipients = [p for p in powers if p != actor]
    summary = GAME_SUMMARIES.get(game.game_id)
    message = PressMessage(
        id=str(uuid.uuid4()),
        seq=next_press_seq(game.game_id),
        sender=actor,
        anonymous=False,
        recipients=recipients,
        body="",
        sent_at=datetime.now(UTC).isoformat(),
        season=game.season,
        year=game.year,
        phase=game.phase,
        draw_powers=list(powers),
        draw_action=action,
        reply_to_id=reply_to_id,
        seat_since=summary.participants[actor].joined_at
        if summary and actor in summary.participants
        else None,
    )
    add_press(game.game_id, message, all_powers=topo.powers)
    await manager.broadcast_press(game.game_id, message)
    await persist_press(game.game_id)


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
    seat_ctx = await require_seat_access(
        game_id,
        req.power,
        current_user,
        allow_sandbox=False,
        sandbox_error_detail="Draws are only available in multiplayer matches.",
    )
    pending_only = False
    withdrawn_problem: str | None = None
    newly_accepted = False
    proposal_powers: list[PowerId] = []
    proposer: PowerId | None = None
    resolved = ""
    async with seat_ctx.locked() as (game, summary):
        require_draw_table(game, summary)
        proposal = _member_proposal(game, req.power)
        proposal_powers = list(proposal.powers)
        proposer = proposal.proposer
        newly_accepted = req.power not in proposal.accepted
        if newly_accepted:
            proposal.accepted.append(req.power)
        if any(p not in proposal.accepted for p in proposal.powers):
            game.state_revision += 1
            pending_only = True
        else:
            # Everyone has accepted: the draw must still be shared by exactly the powers in the game.
            withdrawn_problem = draw_problem(game, summary, proposal.powers)
            if withdrawn_problem:
                game.draw_proposal = None
                game.state_revision += 1
            else:
                conclude_draw(game, summary, proposal.powers)
                clear_ephemeral_sandboxes_for(game.game_id)
                resolved = turn_label(game)

    if pending_only:
        await publish_game_state(game, refresh=False, bump_revision=False)
        if newly_accepted:
            await _announce_draw_in_press(game, req.power, proposal_powers, "accept", proposer)
        return seat_ctx.sanitize_state()

    if withdrawn_problem:
        await publish_game_state(game, refresh=False, bump_revision=False)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"The draw no longer holds and was withdrawn: {withdrawn_problem}",
        )

    # Stored once, like a solo win (best effort).
    await record_completion(game)
    await publish_game_state(game, lobby=True)
    written = await record_turn_notices(game, resolved)
    if newly_accepted:
        await _announce_draw_in_press(game, req.power, proposal_powers, "accept", proposer)
    await notify_turn_resolved(game, resolved, written)
    return seat_ctx.sanitize_state()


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
    seat_ctx = await require_seat_access(
        game_id,
        req.power,
        current_user,
        allow_sandbox=False,
        sandbox_error_detail="Draws are only available in multiplayer matches.",
    )
    async with seat_ctx.locked() as (game, summary):
        require_draw_table(game, summary)
        proposal = _member_proposal(game, req.power)
        proposal_powers = list(proposal.powers)
        proposer = proposal.proposer
        withdraw_proposal(game, req.power)
        game.state_revision += 1
    await publish_game_state(game, refresh=False, bump_revision=False)
    await _announce_draw_in_press(game, req.power, proposal_powers, "decline", proposer)
    return seat_ctx.sanitize_state()
