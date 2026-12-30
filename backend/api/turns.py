"""FastAPI router for turn finalization, simulation, adjudication, and phase clock actions."""

import time

from domain.board import PowerId
from domain.game_state import AdminActionLogEntry, ClockMode, GameState, TimerStage
from domain.issues import IssueSeverity
from domain.orders import SimulationResult
from domain.press import PressEventKind
from domain.requests import (
    FinalizeRequest,
    FinalizeResponse,
    SetPowerRequest,
    TimerToggleRequest,
    TimerVoteRequest,
)
from engine.game_over import is_game_over
from engine.order_utils import (
    confirm_orders,
    refresh_diagnostics_and_simulation,
    turn_label,
)
from engine.phase_timer import (
    settle_timer,
    start_phase_clock,
    vote_choices,
)
from engine.setup_turn import fill_unpicked_setup_slots, is_setup_turn
from engine.topology.registry import get_topology
from engine.validator.orchestrator import validate_orders
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from security.auth import AuthUser, get_current_user
from security.deps import require_game_viewer, require_host_access, require_seat_access
from security.passcode import client_address
from services.notifications.feed import clear_orders_due
from services.order_guards import (
    guard_active_power_turn,
    reject_if_game_over,
    reject_if_not_started,
    reject_stale_turn,
)
from services.press_events import emit_press_event
from services.readiness import everyone_is_ready
from services.turn_service import (
    execute_adjudication,
    publish_game_state,
    timer_players,
)
from storage.store import GAME_SUMMARIES

router = APIRouter()


def _check_timer_stage(game: GameState, power: PowerId, stage: TimerStage) -> None:
    if game.timer is None:
        raise HTTPException(status_code=409, detail="This match has no clock running.")
    if power not in game.timer.players:
        raise HTTPException(status_code=403, detail=f"{power} is not playing in this match.")
    if game.timer.stage != stage:
        raise HTTPException(status_code=409, detail=f"The clock is not {stage.value} any more.")


@router.post(
    "/api/finalize",
    response_model=FinalizeResponse,
    tags=["Match & Tactical Operations"],
    summary="Finalize Orders",
)
async def finalize_power_orders(
    req: FinalizeRequest,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    seat_ctx = await require_seat_access(game_id, req.power, current_user)
    gid = seat_ctx.game.game_id
    ready = False
    expected_turn = ""
    power_issues = []
    async with seat_ctx.locked() as (game, _):
        guard_active_power_turn(game, req.power, turn=req.turn)
        power_issues = validate_orders(
            game.units,
            game.orders,
            include_unassigned_warnings=True,
            target_power=req.power,
            phase=game.phase,
            builds=game.builds,
            retreats=game.retreats,
            topology=get_topology(game.map_id),
            year=game.year,
        )

        blocking_issues = [i for i in power_issues if i.severity != IssueSeverity.INFO]
        if blocking_issues and not req.force:
            refresh_diagnostics_and_simulation(game)
            return FinalizeResponse(
                finalized=False,
                requires_confirmation=True,
                issues=power_issues,
                state=seat_ctx.sanitize_state(),
            )

        topo = get_topology(game.map_id)
        if is_setup_turn(game.season, game.year, game.phase, topo):
            game.orders = fill_unpicked_setup_slots(game.orders, topo, power=req.power)
        confirm_orders(game, req.power)

        if req.power not in game.finalized_powers:
            game.finalized_powers.append(req.power)

        refresh_diagnostics_and_simulation(game)
        game.state_revision += 1
        ready = everyone_is_ready(game)
        expected_turn = turn_label(game)

    await publish_game_state(
        game, refresh=False, lobby=True, persist=not ready, bump_revision=False
    )
    if not ready:
        await clear_orders_due(gid, current_user.user_id if current_user else None)

    if ready:
        await execute_adjudication(game, expected_turn=expected_turn, require_ready=True)
    return FinalizeResponse(
        finalized=True,
        requires_confirmation=False,
        issues=power_issues,
        state=seat_ctx.sanitize_state(),
    )


@router.post(
    "/api/unfinalize",
    response_model=GameState,
    tags=["Match & Tactical Operations"],
    summary="Unfinalize Orders",
)
async def unfinalize_power_orders(
    req: SetPowerRequest,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    seat_ctx = await require_seat_access(game_id, req.power, current_user)
    async with seat_ctx.locked() as (game, _):
        guard_active_power_turn(game, req.power)
        if req.power in game.finalized_powers:
            game.finalized_powers.remove(req.power)
        game.state_revision += 1
    await publish_game_state(game, lobby=True, bump_revision=False)
    return seat_ctx.sanitize_state()


@router.post(
    "/api/simulate",
    response_model=SimulationResult,
    tags=["Match & Tactical Operations"],
    summary="Simulate Turn Resolution",
)
async def simulate_current_orders(
    request: Request,
    game_id: str = Query(),
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    viewer = await require_game_viewer(
        game_id, current_user, x_passcode, client=client_address(request)
    )
    game = viewer.game
    reject_if_game_over(game)
    refresh_diagnostics_and_simulation(game)
    visible = viewer.sanitize_state()
    if visible.preview is None:
        raise HTTPException(status_code=500, detail="Tactical preview could not be computed.")
    return visible.preview


@router.post(
    "/api/adjudicate",
    response_model=GameState,
    tags=["Match & Tactical Operations"],
    summary="Adjudicate Turn & Advance Phase",
)
async def adjudicate_and_advance(
    game_id: str = Query(),
    # The turn the caller meant to resolve. A second click arrives after it resolved and is refused.
    turn: str | None = Query(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    host = await require_host_access(game_id, current_user)
    game = host.game
    gid = game.game_id
    reject_if_not_started(game)
    reject_stale_turn(game, turn)
    expected_turn = turn_label(game)

    admin_entry: AdminActionLogEntry | None = None
    summary = GAME_SUMMARIES.get(gid)
    if summary and not summary.is_sandbox:
        from api.admin_utils import build_admin_log_entry

        admin_entry = await build_admin_log_entry(
            game, [f"[ADMIN OVERRIDE] Force-resolved {expected_turn} Phase."], current_user
        )
        game, _ = host.reverify()
        reject_if_not_started(game)
        reject_stale_turn(game, turn)

    await execute_adjudication(game, admin_entry=admin_entry, expected_turn=expected_turn)
    if admin_entry is not None:
        await emit_press_event(
            game,
            PressEventKind.ADMIN_ACTION,
            body=f"Force-resolved {expected_turn} Phase.",
            event_data={"action": "force_adjudicate"},
        )
    return host.sanitize_state()


@router.post(
    "/api/games/{game_id}/timer/start",
    response_model=GameState,
    tags=["Phase Clock & Timers"],
    summary="Start Phase Clock",
)
async def start_timer(game_id: str, current_user: AuthUser | None = Depends(get_current_user)):
    host = await require_host_access(game_id, current_user)
    async with host.locked() as (game, _):
        reject_if_not_started(game)
        if game.timer:
            raise HTTPException(status_code=409, detail="The clock is already running.")
        players = timer_players(game)
        if not players or is_game_over(game):
            raise HTTPException(
                status_code=409, detail="The clock can only start in a match being played."
            )
        start_phase_clock(game, players, time.time())
    await publish_game_state(game, refresh=False)
    return host.sanitize_state()


@router.post(
    "/api/games/{game_id}/timer/vote",
    response_model=GameState,
    tags=["Phase Clock & Timers"],
    summary="Vote on Turn Duration",
)
async def vote_on_timer(
    game_id: str,
    req: TimerVoteRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    seat_ctx = await require_seat_access(game_id, req.power, current_user)
    async with seat_ctx.locked() as (game, _):
        _check_timer_stage(game, req.power, TimerStage.VOTING)
        if req.choice not in vote_choices(game.timer):
            raise HTTPException(status_code=400, detail="This vote does not offer that length.")
        game.timer.votes[req.power] = req.choice
        settle_timer(game, timer_players(game), time.time())
    await publish_game_state(game, refresh=False)
    return seat_ctx.sanitize_state()


async def _toggle_timer_list(
    game_id: str,
    req: TimerToggleRequest,
    stage: TimerStage,
    attr: str,
    current_user: AuthUser | None,
    *,
    pre_check=None,
) -> GameState:
    seat_ctx = await require_seat_access(game_id, req.power, current_user)
    emitted_event: PressEventKind | None = None
    async with seat_ctx.locked() as (game, _):
        _check_timer_stage(game, req.power, stage)
        if pre_check is not None:
            pre_check(game)
        prev_stage = game.timer.stage
        prev_deadline = game.timer.deadline
        items = getattr(game.timer, attr)
        if req.active and req.power not in items:
            items.append(req.power)
        elif not req.active and req.power in items:
            items.remove(req.power)
        settle_timer(game, timer_players(game), time.time())
        if prev_stage != TimerStage.PAUSED and game.timer.stage == TimerStage.PAUSED:
            emitted_event = PressEventKind.CLOCK_PAUSED
        elif prev_stage == TimerStage.PAUSED and game.timer.stage == TimerStage.RUNNING:
            emitted_event = PressEventKind.CLOCK_RESUMED
        elif (
            attr == "extend_requests"
            and prev_deadline is not None
            and game.timer.deadline is not None
            and game.timer.deadline > prev_deadline
        ):
            emitted_event = PressEventKind.CLOCK_EXTENDED
    await publish_game_state(game, refresh=False)
    if emitted_event is not None:
        await emit_press_event(game, emitted_event)
    return seat_ctx.sanitize_state()


@router.post(
    "/api/games/{game_id}/timer/extend",
    response_model=GameState,
    tags=["Phase Clock & Timers"],
    summary="Request Clock Extension",
)
async def request_timer_extension(
    game_id: str,
    req: TimerToggleRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    return await _toggle_timer_list(
        game_id, req, TimerStage.RUNNING, "extend_requests", current_user
    )


@router.post(
    "/api/games/{game_id}/timer/pause",
    response_model=GameState,
    tags=["Phase Clock & Timers"],
    summary="Ask to Pause a Long Game",
    description=(
        "In a long game a player asks to stop the running clock (or withdraws the ask). It "
        "pauses once as many players ask as an extension needs, keeping the time left; everyone "
        "with units then readies up to resume. A live game pauses by its phase vote instead."
    ),
)
async def request_timer_pause(
    game_id: str,
    req: TimerToggleRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    def _check_long(game: GameState) -> None:
        if game.timer_settings.mode != ClockMode.LONG:
            raise HTTPException(
                status_code=409, detail="A live game pauses by vote when a phase starts."
            )

    return await _toggle_timer_list(
        game_id, req, TimerStage.RUNNING, "pause_requests", current_user, pre_check=_check_long
    )


@router.post(
    "/api/games/{game_id}/timer/ready",
    response_model=GameState,
    tags=["Phase Clock & Timers"],
    summary="Ready Up / Resume Clock",
)
async def ready_up_timer(
    game_id: str,
    req: TimerToggleRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    def _check_not_host_paused(game: GameState) -> None:
        if game.timer.host_paused:
            raise HTTPException(
                status_code=409, detail="The host paused the clock. Only they can resume it."
            )

    return await _toggle_timer_list(
        game_id,
        req,
        TimerStage.PAUSED,
        "ready_powers",
        current_user,
        pre_check=_check_not_host_paused,
    )
