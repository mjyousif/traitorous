"""Locked join helper extracted from `api/seats.py` so seat joins serialize against bans."""

import time
from datetime import UTC, datetime

from domain.game_state import ClockMode, GameParticipant
from domain.requests import GameBootstrapResponse, JoinGameRequest
from engine.game_over import is_game_over
from engine.phase_timer import start_phase_clock
from engine.topology.registry import get_topology
from fastapi import HTTPException
from security.auth import AuthUser
from security.creator import is_creator
from security.deps import locked_live_game_with_summary
from security.passcode import require_passcode
from security.secrecy import (
    has_active_host_ban,
    require_seat_holder,
    resolve_seat_user,
    sanitize_game_state_for_viewer,
    sanitize_summary_for_viewer,
    viewer_power_for,
)
from services import waiting_room
from services.seat_vacancy import active_ban_for
from services.turn_service import publish_game_state, refresh_timer, timer_players
from storage.press_cursors import reset_press_cursors_for_power
from storage.profiles import (
    ensure_profile_loaded,
    resolve_display_name,
    resolve_participant_name,
)
from storage.store import (
    GAME_SUMMARIES,
    GAMES,
    resolve_game_with_summary,
)


def _check_join_access(
    game_id: str,
    summary,
    current_user: AuthUser | None,
    effective_user_id: str,
    passcode: str | None,
    client: str,
    *,
    verify_passcode: bool,
) -> None:
    if (
        summary.has_passcode
        and not summary.is_sandbox
        and has_active_host_ban(summary, current_user)
    ):
        raise HTTPException(
            status_code=403, detail="You have been banned from this match by the host."
        )
    if verify_passcode and summary.has_passcode:
        is_already_participant = is_creator(summary, effective_user_id) or any(
            p.user_id == effective_user_id for p in summary.participants.values()
        )
        if not is_already_participant:
            require_passcode(game_id, passcode, client)
    if not summary.is_sandbox:
        active_ban = active_ban_for(summary, effective_user_id)
        if active_ban is not None:
            detail = (
                "You have surrendered from this match and cannot reclaim a seat."
                if active_ban.reason == "surrender"
                else "You have been banned from this match by the host."
            )
            raise HTTPException(status_code=403, detail=detail)


async def join_seat_under_lock(
    game_id: str,
    req: JoinGameRequest,
    current_user: AuthUser | None,
    *,
    client: str,
) -> GameBootstrapResponse:
    """Validate access, preload profile before locking, then claim the seat under `adjudication_lock`."""
    game_state, summary = await resolve_game_with_summary(game_id)
    effective_user_id = resolve_seat_user(current_user, req.user_id)
    _check_join_access(
        game_id,
        summary,
        current_user,
        effective_user_id,
        req.passcode,
        client,
        verify_passcode=True,
    )
    await ensure_profile_loaded(effective_user_id)
    display_name = resolve_display_name(effective_user_id, fallback=req.display_name)

    gid = game_state.game_id
    should_reset_cursors = False
    async with locked_live_game_with_summary(gid) as (game_state, summary):
        topo = get_topology(game_state.map_id)

        # Re-check bans inside the lock in case the host banned the caller during profile fetch.
        _check_join_access(
            gid,
            summary,
            current_user,
            effective_user_id,
            req.passcode,
            client,
            verify_passcode=False,
        )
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

        if not summary.is_sandbox and not waiting_room.in_waiting_room(summary):
            for p_key, part in summary.participants.items():
                if part.user_id == effective_user_id and p_key != req.power:
                    raise HTTPException(
                        status_code=409,
                        detail=f"You already command {p_key} in this match, and countries cannot be changed once it has started.",
                    )

        for p_key, part in list(summary.participants.items()):
            if part.user_id == effective_user_id and p_key != req.power:
                del summary.participants[p_key]

        summary.participants[req.power] = GameParticipant(
            user_id=effective_user_id,
            display_name=display_name,
            power=req.power,
            joined_at=existing.joined_at if existing is not None else datetime.now(UTC).isoformat(),
        )
        should_reset_cursors = existing is None and not summary.is_sandbox
        became_active = False
        if len(summary.participants) >= 2 and summary.status == "waiting":
            summary.status = "active"
            became_active = True

        if req.power in game_state.surrendered_powers:
            game_state.surrendered_powers.remove(req.power)
            game_state.turn_history.append(
                f"Envoy {display_name} has assumed sovereign command of {req.power} from Civil Disorder."
            )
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

    if should_reset_cursors:
        await reset_press_cursors_for_power(gid, req.power)
    await publish_game_state(game_state, lobby=True)
    live_game = GAMES.get(gid)
    live_summary = GAME_SUMMARIES.get(gid)
    if live_game is None or live_summary is None:
        raise HTTPException(status_code=404, detail=f"Game lobby '{gid}' not found.")
    viewer_power = viewer_power_for(gid, current_user, req.power, summary=live_summary)
    return GameBootstrapResponse(
        state=sanitize_game_state_for_viewer(
            live_game.model_copy(update={"active_power": viewer_power or live_game.active_power}),
            viewer_power,
        ),
        provinces=topo.provinces,
        summary=sanitize_summary_for_viewer(live_summary),
    )
