"""Seats in a match: joining, leaving, surrendering, and picking which of your powers to play."""

from datetime import UTC, datetime

from api.seat_helpers import join_seat_under_lock
from domain.board import PowerId
from domain.game_state import GameParticipant, GameState, MultiplayerGameSummary
from domain.requests import (
    GameBootstrapResponse,
    HideGameRequest,
    JoinGameRequest,
    ReleaseSeatRequest,
    SetPowerRequest,
    SurrenderRequest,
)
from engine.game_over import is_game_over
from engine.order_utils import turn_label
from engine.topology.registry import get_topology
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from security.auth import AuthUser, get_current_user
from security.creator import is_creator
from security.passcode import client_address
from security.secrecy import (
    require_seat_holder,
    resolve_seat_user,
    sanitize_game_state_for_viewer,
    sanitize_summary_for_viewer,
    viewer_power_for,
)
from services import waiting_room
from services.readiness import everyone_is_ready
from services.seat_vacancy import (
    record_game_ban,
    record_surrender_participant,
    vacate_seat_mid_match,
)
from services.turn_service import execute_adjudication, publish_game_state
from storage.profiles import resolve_participant_name
from storage.store import (
    GAME_SUMMARIES,
    GAMES,
    SANDBOX_CHECKPOINTS,
    adjudication_lock,
    delete_game_everywhere,
    is_multiplayer_match,
    persist_game,
    resolve_game,
    resolve_game_with_summary,
    sync_summary,
)
from storage.supabase_codec import is_valid_uuid
from ws.connection_manager import broadcast_lobby_update, manager

router = APIRouter(tags=["Lobby & Match Management"])


@router.post(
    "/api/games/{game_id}/join",
    response_model=GameBootstrapResponse,
    summary="Join Multiplayer Game",
)
async def join_multiplayer_game(
    game_id: str,
    req: JoinGameRequest,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    return await join_seat_under_lock(
        game_id,
        req,
        current_user,
        client=client_address(request),
    )


@router.post(
    "/api/games/{game_id}/release-seat",
    response_model=GameBootstrapResponse,
    summary="Release Seat in Waiting Room",
)
async def release_seat(
    game_id: str,
    req: ReleaseSeatRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    """Free the caller's claimed seat in a waiting room before the match starts."""
    game_state, _ = await resolve_game_with_summary(game_id)

    if current_user and req.user_id and req.user_id != current_user.user_id:
        raise HTTPException(
            status_code=403, detail="Cannot vacate a seat claimed by another player."
        )
    effective_user_id = resolve_seat_user(current_user, req.user_id)

    async with adjudication_lock(game_state.game_id):
        gid = game_state.game_id
        game_state = GAMES.get(gid)
        summary = GAME_SUMMARIES.get(gid)
        if game_state is None or summary is None:
            raise HTTPException(status_code=404, detail=f"Game lobby '{gid}' not found.")
        topo = get_topology(game_state.map_id)

        if summary.is_sandbox:
            raise HTTPException(
                status_code=409,
                detail="Delete a sandbox instead of releasing a seat.",
            )
        if req.power:
            require_seat_holder(
                summary,
                req.power,
                current_user,
                guest_user_id=req.user_id,
                action=f"vacate {req.power}",
            )

        matching: list[tuple[PowerId, GameParticipant]] = [
            (p_key, part)
            for p_key, part in summary.participants.items()
            if part.user_id == effective_user_id and (req.power is None or part.power == req.power)
        ]
        if not matching:
            raise HTTPException(status_code=403, detail="You do not hold a seat in this match.")
        if is_game_over(game_state) or summary.status == "completed":
            raise HTTPException(
                status_code=409,
                detail="This game has already finished; hide it from your list instead.",
            )
        if not waiting_room.in_waiting_room(summary):
            raise HTTPException(
                status_code=409,
                detail="This match has already started; use surrender to leave a live match.",
            )

        for p_key, _ in matching:
            del summary.participants[p_key]

        leaver_is_host = is_creator(summary, effective_user_id)
        if len(summary.participants) == 0 and leaver_is_host:
            # Sanitize while GAME_SUMMARIES[gid] is still present so multiplayer masking runs.
            sanitized_state = sanitize_game_state_for_viewer(game_state)
            if not await delete_game_everywhere(gid):
                for p_key, part in matching:
                    summary.participants[p_key] = part
                raise HTTPException(
                    status_code=503,
                    detail="Could not delete this lobby right now. Please try again.",
                )
            await manager.close_game_sockets(gid)
            await broadcast_lobby_update()
            return GameBootstrapResponse(
                state=sanitized_state,
                provinces=topo.provinces,
                summary=None,
            )

        if leaver_is_host:
            waiting_room.pass_host_on(summary)

        await publish_game_state(game_state, lobby=True, bump_revision=True)
        return GameBootstrapResponse(
            state=sanitize_game_state_for_viewer(game_state),
            provinces=topo.provinces,
            summary=sanitize_summary_for_viewer(summary),
        )


@router.post(
    "/api/games/{game_id}/hide",
    response_model=GameBootstrapResponse,
    summary="Hide Finished Game",
)
async def hide_finished_game(
    game_id: str,
    req: HideGameRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    """Hide a finished match from the caller's My Games list without removing the seat or record."""
    game_state, _ = await resolve_game_with_summary(game_id)
    if current_user and req.user_id and req.user_id != current_user.user_id:
        raise HTTPException(status_code=403, detail="Cannot hide a game for another player.")
    effective_user_id = resolve_seat_user(current_user, req.user_id)

    async with adjudication_lock(game_state.game_id):
        gid = game_state.game_id
        game_state = GAMES.get(gid)
        summary = GAME_SUMMARIES.get(gid)
        if game_state is None or summary is None:
            raise HTTPException(status_code=404, detail=f"Game lobby '{gid}' not found.")
        if summary.is_sandbox:
            raise HTTPException(status_code=409, detail="Delete a sandbox instead of hiding it.")
        if req.power:
            require_seat_holder(
                summary,
                req.power,
                current_user,
                guest_user_id=req.user_id,
                action=f"hide {req.power}",
            )
        all_seats = [
            part
            for part in summary.participants.values()
            if part.user_id == effective_user_id and req.power in (None, part.power)
        ]
        if not all_seats:
            raise HTTPException(status_code=403, detail="You do not hold a seat in this match.")
        if not (is_game_over(game_state) or summary.status == "completed"):
            raise HTTPException(
                status_code=409, detail="Only finished matches can be hidden from My Games."
            )
        return await _hide_finished_game(game_state, summary, all_seats)


async def _hide_finished_game(
    game_state: GameState,
    summary: MultiplayerGameSummary,
    all_seats: list[GameParticipant],
) -> GameBootstrapResponse:
    """Hiding a finished game only takes it out of the player's own list (#527)."""
    seats = [part for part in all_seats if part.hidden_at is None]
    if not seats:
        raise HTTPException(
            status_code=400, detail="User is not an active participant in this game."
        )
    now_iso = datetime.now(UTC).isoformat()
    for part in seats:
        part.hidden_at = now_iso
    await publish_game_state(game_state, refresh=False, lobby=True)
    return GameBootstrapResponse(
        state=sanitize_game_state_for_viewer(game_state),
        provinces=get_topology(game_state.map_id).provinces,
        summary=sanitize_summary_for_viewer(summary),
    )


@router.post(
    "/api/games/{game_id}/surrender",
    response_model=GameBootstrapResponse,
    summary="Surrender Power",
)
async def surrender_power(
    game_id: str,
    req: SurrenderRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    game_state, _ = await resolve_game_with_summary(game_id)
    should_adjudicate = False
    expected_turn = ""
    async with adjudication_lock(game_state.game_id):
        gid = game_state.game_id
        game_state = GAMES.get(gid)
        summary = GAME_SUMMARIES.get(gid)
        if game_state is None or summary is None:
            raise HTTPException(status_code=404, detail=f"Game lobby '{gid}' not found.")
        topo = get_topology(game_state.map_id)

        if summary.is_sandbox:
            raise HTTPException(status_code=409, detail="Cannot surrender a sandbox.")
        p_val = req.power
        if not current_user:
            resolve_seat_user(None, req.user_id)
        part = summary.participants.get(p_val)
        if not part:
            raise HTTPException(
                status_code=403, detail=f"Nobody holds {p_val}'s seat to surrender."
            )
        require_seat_holder(
            summary,
            req.power,
            current_user,
            guest_user_id=req.user_id,
            action=f"surrender command of {p_val}",
        )
        if waiting_room.in_waiting_room(summary):
            raise HTTPException(
                status_code=409,
                detail="The game has not started yet: release your seat instead of surrendering.",
            )
        if is_game_over(game_state) or summary.status == "completed":
            raise HTTPException(status_code=409, detail="Cannot surrender a finished match.")

        disp = resolve_participant_name(part)
        record_surrender_participant(summary, part, p_val)
        record_game_ban(
            summary,
            user_id=part.user_id,
            display_name=disp,
            reason="surrender",
            banned_by=part.user_id,
        )
        vacate_seat_mid_match(
            game_state,
            summary,
            p_val,
            history_line=(
                f"{p_val} ({disp}) has formally surrendered! Sovereign forces have entered Civil Disorder."
            ),
            remove_participant=False,
        )

        expected_turn = turn_label(game_state)
        await publish_game_state(game_state, lobby=True, bump_revision=True)
        should_adjudicate = everyone_is_ready(game_state)
    if should_adjudicate:
        await execute_adjudication(game_state, expected_turn=expected_turn, require_ready=True)
    live_game = GAMES.get(gid)
    live_summary = GAME_SUMMARIES.get(gid)
    if live_game is None or live_summary is None:
        raise HTTPException(status_code=404, detail=f"Game lobby '{gid}' not found.")
    return GameBootstrapResponse(
        state=sanitize_game_state_for_viewer(live_game),
        provinces=topo.provinces,
        summary=sanitize_summary_for_viewer(live_summary),
    )


@router.post(
    "/api/power",
    response_model=GameState,
    summary="Set Active Power",
)
async def set_active_power(
    req: SetPowerRequest,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await resolve_game(game_id)
    gid = game.game_id
    # `active_power` is shared by everyone in the game, so on a live match only its players may
    # move it (checked before map/power validation so outsiders do not learn map metadata).
    if is_multiplayer_match(gid) and viewer_power_for(gid, current_user) is None:
        raise HTTPException(
            status_code=403 if current_user else 401,
            detail="Only a player seated in this match may change its active power.",
        )
    topo = get_topology(game.map_id)
    if req.power not in topo.power_set:
        raise HTTPException(
            status_code=422,
            detail=f"Power '{req.power}' does not exist on map '{game.map_id}'.",
        )
    game.active_power = req.power
    checkpoint = SANDBOX_CHECKPOINTS.get(gid)
    if checkpoint is not None:
        checkpoint.active_power = req.power
    await publish_game_state(game)
    return sanitize_game_state_for_viewer(game, viewer_power_for(gid, current_user, req.power))


@router.post(
    "/api/games/{game_id}/acknowledge-game-over",
    summary="Acknowledge Game Over Modal",
    description="Stamp game_over_seen_at for the caller's seat when they witness the Game Over modal.",
)
async def acknowledge_game_over(
    game_id: str,
    current_user: AuthUser | None = Depends(get_current_user),
):
    game, _ = await resolve_game_with_summary(game_id)
    gid = game.game_id
    async with adjudication_lock(gid):
        game = GAMES.get(gid)
        summary = GAME_SUMMARIES.get(gid)
        if game is None or summary is None:
            raise HTTPException(status_code=404, detail=f"Game lobby '{gid}' not found.")
        if not current_user and not summary.is_sandbox:
            raise HTTPException(
                status_code=401,
                detail="Authentication required to acknowledge game over.",
            )
        matched = [
            part
            for part in summary.participants.values()
            if (current_user is not None and part.user_id == current_user.user_id)
            or (current_user is None and summary.is_sandbox and not is_valid_uuid(part.user_id))
        ]
        if not matched and not summary.is_sandbox:
            raise HTTPException(
                status_code=403,
                detail="You do not hold a seat in this campaign.",
            )
        if not is_game_over(game) and summary.status != "completed":
            raise HTTPException(status_code=409, detail="Game has not concluded yet.")
        if not matched:
            return {
                "ok": True,
                "game_over_seen_at": None,
                "summary": sanitize_summary_for_viewer(summary),
            }

        now_iso = datetime.now(UTC).isoformat()
        seen_at: str | None = None
        for part in matched:
            if not part.game_over_seen_at:
                part.game_over_seen_at = now_iso
            seen_at = part.game_over_seen_at

        sync_summary(gid)
        await persist_game(gid)
        return {
            "ok": True,
            "game_over_seen_at": seen_at,
            "summary": sanitize_summary_for_viewer(summary),
        }
