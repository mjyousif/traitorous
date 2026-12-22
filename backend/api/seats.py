"""Seats in a match: joining, leaving, surrendering, and picking which of your powers to play."""

import time
from datetime import UTC, datetime

from domain.board import PowerId
from domain.game_state import ClockMode, GameParticipant, GameState, MultiplayerGameSummary
from domain.requests import (
    GameBootstrapResponse,
    HideGameRequest,
    JoinGameRequest,
    ReleaseSeatRequest,
    SetPowerRequest,
    SurrenderRequest,
)
from engine.draws import drop_member as drop_draw_member
from engine.game_over import is_game_over
from engine.order_utils import put_into_civil_disorder, turn_label
from engine.phase_timer import start_phase_clock
from engine.topology.registry import get_topology
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from security.auth import AuthUser, get_current_user
from security.creator import is_creator
from security.passcode import client_address, require_passcode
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
    active_ban_for,
    evict_seat_private_sandboxes,
    record_game_ban,
    record_surrender_participant,
)
from services.turn_service import (
    execute_adjudication,
    publish_game_state,
    refresh_timer,
    timer_players,
)
from storage.press_cursors import reset_press_cursors_for_power
from storage.profiles import (
    ensure_profile_loaded,
    resolve_display_name,
    resolve_participant_name,
)
from storage.store import (
    SANDBOX_CHECKPOINTS,
    delete_game_everywhere,
    is_multiplayer_match,
    persist_game,
    resolve_game,
    resolve_game_with_summary,
    sync_summary,
)
from storage.supabase_codec import is_valid_uuid
from ws.connection_manager import (
    broadcast_lobby_update,
)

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
    game_state, summary = await resolve_game_with_summary(game_id)
    topo = get_topology(game_state.map_id)
    effective_user_id = resolve_seat_user(current_user, req.user_id)
    if waiting_room.draw_pending(summary):
        # Countries are drawn at Start: a player signs up to the pool, which picks the seat.
        req.power = waiting_room.pool_place(summary, effective_user_id)
        if req.power is None:
            raise HTTPException(status_code=409, detail="The pool is full.")
    if req.power is None:
        raise HTTPException(status_code=422, detail="Pick a country to join as.")
    if req.power not in topo.power_set:
        raise HTTPException(
            status_code=422,
            detail=f"Power '{req.power}' does not exist on map '{game_state.map_id}'.",
        )
    if req.power in game_state.rules.inactive_powers:
        raise HTTPException(
            status_code=409,
            detail=f"{req.power} sits out this match, so its seat cannot be taken.",
        )

    if summary.has_passcode:
        is_already_participant = is_creator(summary, effective_user_id) or any(
            p.user_id == effective_user_id for p in summary.participants.values()
        )
        if not is_already_participant:
            require_passcode(game_id, req.passcode, client_address(request))

    if not summary.is_sandbox:
        active_ban = active_ban_for(summary, effective_user_id)
        if active_ban is not None:
            detail = (
                "You have surrendered from this match and cannot reclaim a seat."
                if active_ban.reason == "surrender"
                else "You have been banned from this match by the host."
            )
            raise HTTPException(status_code=403, detail=detail)

    existing = summary.participants.get(req.power)
    if existing and existing.user_id != effective_user_id:
        raise HTTPException(
            status_code=409,
            detail=f"{req.power} is already claimed by {resolve_participant_name(existing)}.",
        )
    require_seat_holder(
        summary,
        req.power,
        current_user,
        guest_user_id=req.user_id,
        action="re-enter this claimed seat",
    )

    finished = is_game_over(game_state) or summary.status == "completed"
    if finished and existing is None and not summary.is_sandbox:
        raise HTTPException(
            status_code=409, detail="This match has finished, so its seats cannot be taken."
        )

    # Only a waiting room lets a player change seats. A started match that drops below two players
    # reads "waiting" again, and its last player still keeps the country they have.
    if not summary.is_sandbox and not waiting_room.in_waiting_room(summary):
        for p_key, part in summary.participants.items():
            if part.user_id == effective_user_id and p_key != req.power:
                raise HTTPException(
                    status_code=409,
                    detail=f"You already command {p_key} in this match, and countries cannot be changed once it has started.",
                )

    await ensure_profile_loaded(effective_user_id)
    display_name = resolve_display_name(effective_user_id, fallback=req.display_name)
    for p_key, part in list(summary.participants.items()):
        if part.user_id == effective_user_id and p_key != req.power:
            del summary.participants[p_key]

    summary.participants[req.power] = GameParticipant(
        user_id=effective_user_id,
        display_name=display_name,
        power=req.power,
        joined_at=existing.joined_at if existing is not None else datetime.now(UTC).isoformat(),
    )
    if existing is None and not summary.is_sandbox:
        await reset_press_cursors_for_power(game_state.game_id, req.power)
    became_active = False
    if len(summary.participants) >= 2 and summary.status == "waiting":
        summary.status = "active"
        became_active = True

    if req.power in game_state.surrendered_powers:
        game_state.surrendered_powers.remove(req.power)
        game_state.turn_history.append(
            f"Envoy {display_name} has assumed sovereign command of {req.power} from Civil Disorder."
        )
    # After the power leaves Civil Disorder: the clock counts only powers not surrendered, so a
    # replacement settled in before then joins the clock at once (#767, #790). If the match dropped
    # below two players earlier, the clock was cleared to None; restart it on refill (#865).
    if (
        became_active
        and game_state.timer is None
        and game_state.timer_settings.mode != ClockMode.OFF
        and not is_game_over(game_state)
    ):
        start_phase_clock(game_state, timer_players(game_state), time.time())
    else:
        refresh_timer(game_state)

    if summary.is_sandbox:
        game_state.active_power = req.power
    await publish_game_state(game_state, lobby=True)
    return GameBootstrapResponse(
        state=sanitize_game_state_for_viewer(
            game_state.model_copy(update={"active_power": req.power}),
            req.power,
        ),
        provinces=topo.provinces,
        summary=sanitize_summary_for_viewer(summary),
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
    game_state, summary = await resolve_game_with_summary(game_id)
    topo = get_topology(game_state.map_id)

    if current_user and req.user_id and req.user_id != current_user.user_id:
        raise HTTPException(
            status_code=403, detail="Cannot vacate a seat claimed by another player."
        )
    effective_user_id = resolve_seat_user(current_user, req.user_id)

    if summary.is_sandbox:
        raise HTTPException(
            status_code=409,
            detail="Delete a sandbox instead of releasing a seat.",
        )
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

    if req.power:
        require_seat_holder(
            summary,
            req.power,
            current_user,
            guest_user_id=req.user_id,
            action=f"vacate {req.power}",
        )

    leaving_powers: list[PowerId] = []
    for p_key, part in list(summary.participants.items()):
        if part.user_id == effective_user_id and (req.power is None or part.power == req.power):
            leaving_powers.append(part.power)
            del summary.participants[p_key]

    if not leaving_powers:
        raise HTTPException(
            status_code=400, detail="User is not an active participant in this game."
        )

    leaver_is_host = is_creator(summary, effective_user_id)
    if len(summary.participants) == 0 and leaver_is_host:
        await delete_game_everywhere(game_id)
        await broadcast_lobby_update()
        return GameBootstrapResponse(state=game_state, provinces=topo.provinces, summary=None)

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
    game_state, summary = await resolve_game_with_summary(game_id)
    if current_user and req.user_id and req.user_id != current_user.user_id:
        raise HTTPException(status_code=403, detail="Cannot hide a game for another player.")
    effective_user_id = resolve_seat_user(current_user, req.user_id)
    if summary.is_sandbox:
        raise HTTPException(status_code=409, detail="Delete a sandbox instead of hiding it.")
    if not (is_game_over(game_state) or summary.status == "completed"):
        raise HTTPException(
            status_code=409, detail="Only finished matches can be hidden from My Games."
        )
    if req.power:
        require_seat_holder(
            summary,
            req.power,
            current_user,
            guest_user_id=req.user_id,
            action=f"hide {req.power}",
        )
    return await _hide_finished_game(game_state, summary, effective_user_id, req.power)


async def _hide_finished_game(
    game_state: GameState,
    summary: MultiplayerGameSummary,
    user_id: str,
    power: PowerId | None,
) -> GameBootstrapResponse:
    """Hiding a finished game only takes it out of the player's own list (#527)."""
    seats = [
        part
        for part in summary.participants.values()
        if part.user_id == user_id and part.hidden_at is None and power in (None, part.power)
    ]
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
    game_state, summary = await resolve_game_with_summary(game_id)
    topo = get_topology(game_state.map_id)

    if summary.is_sandbox:
        raise HTTPException(status_code=409, detail="Cannot surrender a sandbox.")
    if waiting_room.in_waiting_room(summary):
        raise HTTPException(
            status_code=409,
            detail="The game has not started yet: release your seat instead of surrendering.",
        )
    if is_game_over(game_state) or summary.status == "completed":
        raise HTTPException(status_code=409, detail="Cannot surrender a finished match.")

    p_val = req.power
    part = summary.participants.get(p_val)
    if not part:
        raise HTTPException(status_code=403, detail=f"Nobody holds {p_val}'s seat to surrender.")
    if not current_user:
        resolve_seat_user(None, req.user_id)
    require_seat_holder(
        summary,
        req.power,
        current_user,
        guest_user_id=req.user_id,
        action=f"surrender command of {p_val}",
    )

    if req.power not in game_state.surrendered_powers:
        game_state.surrendered_powers.append(req.power)

    put_into_civil_disorder(game_state, req.power)
    drop_draw_member(game_state, req.power)

    if req.power in game_state.finalized_powers:
        game_state.finalized_powers.remove(req.power)

    disp = resolve_participant_name(part)
    game_state.turn_history.append(
        f"{p_val} ({disp}) has formally surrendered! Sovereign forces have entered Civil Disorder."
    )

    record_surrender_participant(summary, part, p_val)
    record_game_ban(
        summary,
        user_id=part.user_id,
        display_name=disp,
        reason="surrender",
        banned_by=part.user_id,
    )
    evict_seat_private_sandboxes(game_id, p_val)
    if len(summary.participants) < 2 and summary.status == "active":
        summary.status = "waiting"

    refresh_timer(game_state)
    expected_turn = turn_label(game_state)
    await publish_game_state(game_state, lobby=True, bump_revision=True)
    if everyone_is_ready(game_state):
        await execute_adjudication(game_state, expected_turn=expected_turn, require_ready=True)
    return GameBootstrapResponse(
        state=sanitize_game_state_for_viewer(game_state),
        provinces=topo.provinces,
        summary=sanitize_summary_for_viewer(summary),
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
    topo = get_topology(game.map_id)
    if req.power not in topo.power_set:
        raise HTTPException(
            status_code=422,
            detail=f"Power '{req.power}' does not exist on map '{game.map_id}'.",
        )
    # `active_power` is shared by everyone in the game, so on a live match only its players may
    # move it (it never decides whose orders anyone sees).
    if is_multiplayer_match(gid) and viewer_power_for(gid, current_user) is None:
        raise HTTPException(
            status_code=403 if current_user else 401,
            detail="Only a player seated in this match may change its active power.",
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
    game, summary = await resolve_game_with_summary(game_id)
    gid = game.game_id
    if not is_game_over(game) and summary.status != "completed":
        raise HTTPException(status_code=409, detail="Game has not concluded yet.")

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
    if not matched:
        if not summary.is_sandbox:
            raise HTTPException(
                status_code=403,
                detail="You do not hold a seat in this campaign.",
            )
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
