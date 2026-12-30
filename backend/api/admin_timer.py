"""
FastAPI router for the host's overrides of the phase clock (GitHub issue #393).

The host may pause the clock (a pause only they can lift), resume it, set when it runs out
(time left, a nudge to the running deadline, or a wall-clock time, which also ends a vote),
turn it off, and change the match's clock lengths. Every override is recorded in the admin
action log, which the players acknowledge. Like the other admin routes (rollback, set-turn,
board-edit) they live under `/api/admin/` and name the match with `?game_id=`. Starting the
clock stays with the players' clock routes in `turns.py` (`/api/games/{game_id}/timer/start`).
"""

import time
from collections.abc import Callable
from datetime import datetime

from api.admin_utils import append_admin_log_sync, resolve_admin_actor
from domain.game_state import (
    MAX_CLOCK_MINUTES,
    ClockMode,
    GameState,
    TimerSettings,
    TimerStage,
)
from domain.press import PressEventKind
from domain.requests import TimerDeadlineRequest
from engine.phase_timer import host_pause, host_resume, host_set_deadline
from fastapi import APIRouter, Depends, HTTPException, Query
from security.auth import AuthUser, get_current_user
from security.deps import HostAccess, require_host_access
from services.order_guards import reject_if_game_over, reject_if_not_started
from services.press_events import emit_press_event
from services.turn_service import publish_game_state, timer_players
from storage.profiles import ensure_profile_loaded

router = APIRouter(tags=["Administrator & Creator Controls"])

# A deadline must leave the players some time, and no clock may be set further out than this.
MIN_SECONDS_LEFT = 10
MAX_SECONDS_LEFT = MAX_CLOCK_MINUTES * 60


async def _host_match(game_id: str, current_user: AuthUser | None) -> HostAccess:
    """The match, once the caller is shown to be its host (auth before sandbox/status 409)."""
    return await require_host_access(
        game_id,
        current_user,
        allow_sandbox=False,
        sandbox_error_detail="Only a multiplayer match has a turn clock.",
    )


def _check_active_timer_match(game: GameState) -> None:
    reject_if_game_over(game)
    reject_if_not_started(game)


def _require_clock(game: GameState) -> None:
    if game.timer is None:
        raise HTTPException(status_code=409, detail="This match has no clock running.")


async def _run_host_timer_change(
    game_id: str,
    current_user: AuthUser | None,
    mutate: Callable[[GameState], str],
    *,
    event_kind: PressEventKind = PressEventKind.ADMIN_ACTION,
) -> GameState:
    """Authorize host, preload profile, mutate & log under lock, then publish outside lock."""
    host = await _host_match(game_id, current_user)
    actor_id = resolve_admin_actor(host.game.game_id, current_user)
    await ensure_profile_loaded(actor_id)
    async with host.locked() as (game, _):
        _check_active_timer_match(game)
        line = mutate(game)
        summary_line = line if line.startswith("[ADMIN OVERRIDE]") else f"[ADMIN OVERRIDE] {line}"
        append_admin_log_sync(game, [summary_line], actor_id)
        game.state_revision += 1
    await publish_game_state(game, refresh=False, bump_revision=False)
    await emit_press_event(
        game,
        event_kind,
        body=line.removeprefix("[ADMIN OVERRIDE] ").strip(),
        event_data={"action": "timer", "by_host": True},
    )
    return host.sanitize_state()


def _describe_length(seconds: float) -> str:
    """A length in its two biggest units, as the client writes it: "45 min", "1 h 30 min", "2 d 3 h"."""
    minutes = max(1, round(seconds / 60))
    if minutes < 60:
        return f"{minutes} min"
    if minutes < 24 * 60:
        hours, rest = divmod(minutes, 60)
        return f"{hours} h {rest} min" if rest else f"{hours} h"
    days, rest = divmod(minutes, 24 * 60)
    hours = rest // 60
    return f"{days} d {hours} h" if hours else f"{days} d"


def describe_clock(settings: TimerSettings) -> str:
    """The pace and lengths in a sentence, for the admin log."""
    retreats = _describe_length(settings.retreat_minutes * 60)
    builds = _describe_length(settings.adjustment_minutes * 60)
    if settings.mode == ClockMode.LONG:
        orders = _describe_length(settings.movement_minutes * 60)
        return (
            f"Set a long-term clock: Orders run {orders}, Retreats {retreats}, Builds {builds}, "
            "with no vote between turns."
        )
    options = ", ".join(_describe_length(m * 60) for m in settings.vote_minutes)
    return (
        f"Set the clock lengths: votes offer {options} or pause, a vote lasts "
        f"{settings.vote_window_seconds} s, Retreats run {retreats} and Builds {builds}."
    )


@router.post(
    "/api/admin/timer/pause",
    response_model=GameState,
    summary="Host: Pause Clock",
)
async def host_pause_timer(
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    def _mutate(game: GameState) -> str:
        _require_clock(game)
        if game.timer.stage == TimerStage.PAUSED and game.timer.host_paused:
            raise HTTPException(status_code=409, detail="The clock is already paused.")
        host_pause(game.timer, time.time())
        return "Paused the turn clock."

    return await _run_host_timer_change(
        game_id, current_user, _mutate, event_kind=PressEventKind.CLOCK_PAUSED
    )


@router.post(
    "/api/admin/timer/resume",
    response_model=GameState,
    summary="Host: Resume Clock",
)
async def host_resume_timer(
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    def _mutate(game: GameState) -> str:
        _require_clock(game)
        if game.timer.stage != TimerStage.PAUSED:
            raise HTTPException(status_code=409, detail="The clock is not paused.")
        players = timer_players(game)
        if not players:
            raise HTTPException(status_code=409, detail="Nobody is left playing in this match.")
        had_left = game.timer.seconds_left
        host_resume(game, players, time.time())
        if game.timer.stage == TimerStage.VOTING:
            what = "opened a new vote"
        elif game.timer_settings.mode == ClockMode.LONG and had_left:
            what = "gave the phase back the time it had left"
        else:
            what = "restarted the clock"
        return f"Resumed the turn clock and {what}."

    return await _run_host_timer_change(
        game_id, current_user, _mutate, event_kind=PressEventKind.CLOCK_RESUMED
    )


@router.post(
    "/api/admin/timer/deadline",
    response_model=GameState,
    summary="Host: Set Clock Deadline",
)
async def host_set_timer_deadline(
    req: TimerDeadlineRequest,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    def _mutate(game: GameState) -> str:
        _require_clock(game)
        timer = game.timer
        now = time.time()
        if req.adjust_seconds is not None:
            if timer.stage != TimerStage.RUNNING or timer.deadline is None:
                raise HTTPException(
                    status_code=409, detail="Only a running clock can be moved forward or back."
                )
            deadline = timer.deadline + req.adjust_seconds
        elif req.seconds_left is not None:
            deadline = now + req.seconds_left
        else:
            deadline = req.deadline
        left = deadline - now
        if left < MIN_SECONDS_LEFT:
            raise HTTPException(
                status_code=400,
                detail=f"The clock must have at least {MIN_SECONDS_LEFT} seconds left.",
            )
        if left > MAX_SECONDS_LEFT:
            raise HTTPException(
                status_code=400, detail="The clock cannot be set more than 30 days out."
            )

        was = timer.stage
        host_set_deadline(timer, deadline, now)
        if req.adjust_seconds is not None:
            sign = "Added" if req.adjust_seconds >= 0 else "Took"
            word = "to" if req.adjust_seconds >= 0 else "off"
            line = f"{sign} {_describe_length(abs(req.adjust_seconds))} {word} the turn clock."
        elif req.deadline is not None:
            stamp = datetime.fromtimestamp(deadline).astimezone().strftime("%Y-%m-%d %H:%M %Z")
            line = f"Set the turn clock to run out at {stamp}."
        else:
            line = f"Set the turn clock to {_describe_length(left)} left."
        if was == TimerStage.VOTING:
            line = f"Ended the vote. {line}"
        elif was == TimerStage.PAUSED:
            line = f"Lifted the pause. {line}"
        return line

    return await _run_host_timer_change(game_id, current_user, _mutate)


@router.post(
    "/api/admin/timer/stop",
    response_model=GameState,
    summary="Host: Turn Clock Off",
)
async def host_stop_timer(
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    def _mutate(game: GameState) -> str:
        _require_clock(game)
        game.timer = None
        return "Turned the turn clock off. The match is untimed."

    return await _run_host_timer_change(game_id, current_user, _mutate)


@router.put(
    "/api/admin/timer/settings",
    response_model=GameState,
    summary="Host: Set Clock Lengths",
)
async def host_set_timer_settings(
    req: TimerSettings,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    def _mutate(game: GameState) -> str:
        if req == game.timer_settings:
            raise HTTPException(status_code=409, detail="Those are already the clock lengths.")
        game.timer_settings = req
        return f"{describe_clock(req)} They apply from the next vote or phase."

    return await _run_host_timer_change(game_id, current_user, _mutate)
