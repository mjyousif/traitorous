"""Turn-lifecycle orchestration: state publishing, phase adjudication, and timer ticks."""

import logging
import time
from collections.abc import Sequence
from datetime import UTC, datetime

from domain.board import PowerId
from domain.game_state import AdminActionLogEntry, GameState, TimerStage
from domain.orders import UnitLoss
from domain.press import PressEventKind
from engine.adjudicator.resolver import adjudicate_turn
from engine.adjudicator.territory import powers_in_game
from engine.end_year import end_year_line, end_year_victors, is_past_end_year
from engine.game_over import is_game_over
from engine.order_utils import (
    create_default_orders,
    refresh_diagnostics_and_simulation,
    turn_label,
)
from engine.phase_timer import (
    close_vote,
    has_expired,
    settle_timer,
    start_phase_clock,
)
from engine.topology.registry import get_topology
from engine.unit_losses import find_unit_losses
from fastapi import BackgroundTasks
from services.notifications.adjudication import notify_turn_resolved
from services.notifications.feed import record_turn_notices
from services.order_guards import reject_if_game_over
from services.press_events import emit_press_event
from services.readiness import everyone_is_ready
from storage import store
from storage.completed_stats import record_completion
from storage.phases import append_resolved_phase
from storage.store import (
    GAME_SUMMARIES,
    PRIVATE_SANDBOXES,
    SANDBOX_CHECKPOINTS,
    adjudication_lock,
    clear_ephemeral_sandboxes_for,
)
from ws.connection_manager import (
    broadcast_game_update,
    broadcast_lobby_update,
)

logger = logging.getLogger("diplomacy.server")


async def publish_game_state(
    game: GameState,
    *,
    refresh: bool = True,
    lobby: bool = False,
    persist: bool = True,
    background_tasks: BackgroundTasks | None = None,
    bump_revision: bool = False,
) -> GameState:
    """Refresh derived tactical fields, sync summary, persist, and broadcast game updates."""
    gid = game.game_id
    if bump_revision:
        game.state_revision += 1
    if refresh:
        refresh_diagnostics_and_simulation(game)
    if background_tasks is not None:
        store.sync_summary(gid)
        background_tasks.add_task(broadcast_game_update, gid, game)
        if lobby:
            background_tasks.add_task(broadcast_lobby_update)
        if persist:
            background_tasks.add_task(store.persist_game, gid)
        return game

    if persist:
        await store.persist_game(gid)
    await broadcast_game_update(gid, game)
    if lobby:
        await broadcast_lobby_update()
    return game


async def publish_and_maybe_adjudicate(
    game: GameState,
    *,
    expected_turn: str,
    should_adjudicate: bool,
    refresh: bool = True,
    lobby: bool = True,
    bump_revision: bool = False,
) -> GameState:
    """Persist and publish state, then trigger readiness adjudication if all remaining powers are finalized."""
    await publish_game_state(
        game,
        refresh=refresh,
        lobby=lobby,
        bump_revision=bump_revision,
    )
    if should_adjudicate:
        await execute_adjudication(game, expected_turn=expected_turn, require_ready=True)
    return game


def timer_players(game: GameState) -> list[PowerId]:
    """The powers that vote on and share the clock: everyone seated and still in the game."""
    summary = GAME_SUMMARIES.get(game.game_id)
    if not summary or summary.is_sandbox or summary.status != "active":
        return []
    in_game = powers_in_game(game.units, game.ownership, topology=get_topology(game.map_id))
    return [
        part.power
        for part in summary.participants.values()
        if part.power not in game.surrendered_powers and part.power in in_game
    ]


def refresh_timer(game: GameState) -> None:
    """Bring the clock up to date after players join or go."""
    if game.timer is None:
        return
    players = timer_players(game)
    if players:
        settle_timer(game, players, time.time())
    else:
        game.timer = None


async def execute_adjudication(
    game: GameState,
    admin_entry: AdminActionLogEntry | None = None,
    *,
    expected_turn: str | None = None,
    require_ready: bool = False,
) -> GameState:
    """Resolve the phase being played, then any phase nobody is left to wait for.

    Resolving a phase persists and broadcasts, so it awaits, and a second caller could arrive
    meanwhile. Two guards make sure a phase is resolved once and only once:

    - A per-game lock admits one resolver at a time. The loop below runs inside it, so a phase
      that follows by itself never needs to take the lock again.
    - `expected_turn` is the turn label the caller decided to resolve (default: the one on the
      board when it called). A caller that waited for the lock while another resolved that turn
      finds the board has moved on and does nothing, rather than resolving the next turn too.
      A caller that awaits anything between deciding and calling passes the label it decided on.
    - `require_ready`: when True (auto-resolution triggered by readiness), re-verify
      `everyone_is_ready(game)` inside the lock so an unfinalize or order edit arriving during
      an earlier `await` cancels resolution.

    Once the loop is done, still inside the lock, the players who must act next get an in-app
    notice (`services.notifications.feed`, #683); once released, they are emailed, once for the
    whole run (`services.notifications.adjudication`, #494). Neither ever raises.
    """
    expected = expected_turn or turn_label(game)
    async with adjudication_lock(game.game_id):
        if turn_label(game) != expected:
            return game
        if require_ready and not everyone_is_ready(game):
            return game
        await _resolve_phase(game, admin_entry)
        while everyone_is_ready(game):
            await _resolve_phase(game, earlier_losses=game.unit_losses)
        written = await record_turn_notices(game, expected)
    await notify_turn_resolved(game, expected, written)
    return game


async def _resolve_phase(
    game: GameState,
    admin_entry: AdminActionLogEntry | None = None,
    earlier_losses: Sequence[UnitLoss] = (),
) -> None:
    """Resolve the current phase. Only `execute_adjudication` calls it, holding the game's lock.

    `earlier_losses` are those of the phases already resolved in the same run, which the players
    never saw: they stay on the board's `unit_losses` with this phase's own.
    """
    gid = game.game_id

    reject_if_game_over(game)

    topo = get_topology(game.map_id)
    result = adjudicate_turn(
        game.units,
        game.orders,
        game.ownership,
        game.season,
        game.year,
        game.phase,
        retreats=game.retreats,
        topology=topo,
    )
    # Only now: a phase the rules engine could not resolve is still being played.
    append_resolved_phase(gid, game)
    losses = find_unit_losses(game.units, game.orders, result, game.season, game.year, game.phase)
    prev_label = turn_label(game)
    next_season = result.next_season or ("Fall" if game.season == "Spring" else "Spring")
    next_year = result.next_year or (game.year if game.season == "Spring" else game.year + 1)
    next_phase = result.next_phase or "Movement"
    out_of_years = not result.winner and is_past_end_year(
        game.rules.end_year, next_season, next_year, next_phase
    )
    if out_of_years:
        # The game ends on the turn just played, as an outright win does: no builds follow.
        next_season, next_year, next_phase = game.season, game.year, game.phase
        result.builds = None

    new_orders = create_default_orders(result.new_units, next_phase, result.builds)
    history_entry = (
        f"[ADMIN OVERRIDE] Force-resolved {prev_label}: "
        f"{len(result.summary)} tactical actions processed."
        if admin_entry
        else f"Resolved {prev_label}: {len(result.summary)} tactical actions processed."
    )
    game.season = next_season
    game.year = next_year
    game.phase = next_phase
    game.units = result.new_units
    game.orders = new_orders
    game.ownership = result.new_ownership
    game.builds = result.builds
    game.retreats = result.retreats
    game.unit_losses = [*earlier_losses, *losses]
    game.finalized_powers = []
    # A draw is offered for the turn being played; the board it was weighed on has changed.
    game.draw_proposal = None
    game.state_revision += 1
    game.board_revision += 1
    game.turn_history.insert(0, history_entry)
    if admin_entry:
        game.admin_log.append(admin_entry)
    if result.winner:
        _conclude(game, [result.winner], f"{result.winner} has won the game in {prev_label}.")
    elif out_of_years:
        victors = end_year_victors(game, _seated_powers(gid))
        game.end_year_reached = True
        _conclude(game, victors, end_year_line(game, victors))
    if is_game_over(game):
        # Stored once, from the same pass that fills the War Ledger (best effort).
        await record_completion(game)
    if game.timer:
        start_phase_clock(game, timer_players(game), time.time())
    if summary := GAME_SUMMARIES.get(gid):
        summary.last_moved_at = datetime.now(UTC).isoformat()
    if gid not in PRIVATE_SANDBOXES and SANDBOX_CHECKPOINTS.get(gid) is None:
        clear_ephemeral_sandboxes_for(gid)
    await publish_game_state(game, lobby=True)
    if result.winner:
        await emit_press_event(
            game,
            PressEventKind.GAME_OVER,
            event_data={"winner": result.winner},
        )


def _seated_powers(gid: str) -> set[PowerId]:
    """The countries that have a player; a Hypothetical Mode copy's are its match's."""
    match_id = PRIVATE_SANDBOXES[gid][0] if gid in PRIVATE_SANDBOXES else gid
    summary = GAME_SUMMARIES.get(match_id)
    if summary is None or summary.is_sandbox:
        return set()
    return {part.power for part in summary.participants.values()}


def _conclude(game: GameState, victors: list[PowerId], line: str) -> None:
    """End the game: one victor wins it, several share a draw."""
    if len(victors) == 1:
        game.winner = victors[0]
    else:
        game.draw_powers = list(victors)
    game.timer = None
    game.turn_history.insert(0, line)
    if summary := GAME_SUMMARIES.get(game.game_id):
        summary.winner = game.winner
        summary.draw_powers = list(game.draw_powers)
        summary.status = "completed"
        if not summary.completed_at:
            summary.completed_at = datetime.now(UTC).isoformat()


async def tick_timer(game: GameState) -> None:
    """Act on a deadline that has passed."""
    timer = game.timer
    if not has_expired(timer, time.time()):
        return
    if timer.stage == TimerStage.RUNNING:
        try:
            await execute_adjudication(game)
        except Exception:
            logger.exception("Could not resolve %s when its clock ran out.", game.game_id)
            timer.stage = TimerStage.PAUSED
            timer.deadline = None
            await publish_game_state(game, refresh=False)
        return
    close_vote(timer, time.time())
    await publish_game_state(game, refresh=False)
