"""Authoritative in-memory L1 store and Supabase persistence coordinator."""

import asyncio
import logging
from datetime import UTC, datetime
from typing import Any

from domain.board import PowerId
from domain.game_state import (
    BoardPreview,
    GameState,
    MultiplayerGameSummary,
    PreviewUnit,
    TimerStage,
)
from engine.adjudicator.territory import displayed_owners
from engine.game_over import is_game_over
from engine.order_utils import get_required_finalizing_powers
from engine.reachability import compute_unit_options
from engine.topology.registry import find_topology
from fastapi import HTTPException
from storage import supabase
from storage.capacity import (
    GAME_LAST_ACCESS,
    has_active_connections,
    raise_game_capacity_exceeded,
    touch_game,
)
from storage.game_results import (
    flush_result_mutation,
    forget_game_result,
    has_pending_result,
    mark_result_removed,
)
from storage.phases import (
    GAME_HISTORY as GAME_HISTORY,
)
from storage.phases import (
    HISTORY_UNSAVED as HISTORY_UNSAVED,
)
from storage.phases import (
    clear_phase_tracking,
    current_phase_count,
    has_unsaved_phases,
    set_loaded_phase_state,
)
from storage.press import (
    GAME_PRESS as GAME_PRESS,
)
from storage.press import (
    PRESS_UNSAVED as PRESS_UNSAVED,
)
from storage.press import (
    clear_press_tracking,
)
from storage.press_cursors import has_unsaved_press_cursors
from storage.profiles import PROFILE_NAMES as PROFILE_NAMES
from storage.profiles import resolve_display_name, resolve_participant_name
from storage.supabase import GAME_DB_IDS as GAME_DB_IDS
from storage.supabase import LoadedGame, SupabaseUnavailable
from storage.write_coalescer import CoalescedGameWriter

logger = logging.getLogger("diplomacy.server")

MAX_ACTIVE_GAMES = 250

GAMES: dict[str, GameState] = {}
SANDBOX_CHECKPOINTS: dict[str, GameState | None] = {}
# The history a solo sandbox started from. Leaving the sandbox puts it back, so turns played
# hypothetically never show up as real ones or become a rollback target.
SANDBOX_HISTORY_CHECKPOINTS: dict[str, list[GameState]] = {}
GAME_SUMMARIES: dict[str, MultiplayerGameSummary] = {}
GAME_PASSCODES: dict[str, str] = {}
GAME_WRITER = CoalescedGameWriter()
UNSAVED_GAMES: set[str] = GAME_WRITER.unsaved
SAVES_RUNNING: dict[str, bool] = GAME_WRITER.running
_SAVE_DONE_EVENTS: dict[str, asyncio.Event] = GAME_WRITER.done_events
_DELETING_DEPTH: dict[str, int] = {}
PRIVATE_SANDBOXES: dict[str, tuple[str, PowerId]] = {}
PRIVATE_SANDBOX_TURNS: dict[str, tuple[str, int, str]] = {}
# Preserves a solo/saved sandbox's hypothetical branch for the current real turn across exit/re-enter.
SANDBOX_BRANCHES: dict[str, tuple[tuple[str, int, str], GameState, list[GameState]]] = {}
# One resolver per game at a time (see `adjudication_lock`), with the loop each lock was made on.
ADJUDICATION_LOCKS: dict[str, tuple[asyncio.AbstractEventLoop, asyncio.Lock]] = {}
# Tracks last persisted seat/finalization snapshot so order-only clicks skip seat RPC round-trips.
_LAST_PARTICIPANTS_SIG: dict[str, tuple[Any, ...]] = {}


def _participants_signature(
    summary: MultiplayerGameSummary | None, state: GameState
) -> tuple[Any, ...]:
    if summary is None:
        return ()
    finalized = frozenset(state.finalized_powers)
    surrendered = tuple(sorted(state.surrendered_powers))
    seats = tuple(
        (
            pwr,
            part.user_id,
            part.display_name if not supabase.is_valid_uuid(part.user_id) else None,
            part.joined_at,
            bool(part.surrendered),
            part.surrendered_at,
            part.game_over_seen_at,
            part.hidden_at,
            pwr in finalized,
        )
        for pwr, part in sorted(summary.participants.items())
    )
    surrendered_parts = tuple(
        (
            p.power,
            p.user_id,
            p.surrendered_at,
            p.ban_lifted_at,
        )
        for p in summary.surrendered_participants
    )
    bans = tuple(
        (
            b.user_id,
            b.display_name if not supabase.is_valid_uuid(b.user_id) else None,
            b.reason,
            b.banned_by,
            b.banned_at,
            b.lifted_by,
            b.lifted_at,
        )
        for b in sorted(summary.bans, key=lambda b: (b.user_id, b.banned_at))
    )
    return (seats, surrendered, surrendered_parts, bans)


def hydrate_summary_profiles(summary: MultiplayerGameSummary) -> MultiplayerGameSummary:
    """Resolve participants' display_name from PROFILE_NAMES (UUID-authoritative)."""
    for part in summary.participants.values():
        part.display_name = resolve_participant_name(part)
    for part in summary.surrendered_participants:
        part.display_name = resolve_participant_name(part)
    for ban in summary.bans:
        ban.display_name = resolve_display_name(ban.user_id, fallback=ban.display_name)
        if ban.banned_by:
            ban.banned_by_name = resolve_display_name(ban.banned_by, fallback=ban.banned_by_name)
    return summary


def lacks_summary(game_id: str) -> bool:
    """True for a game held in memory with no summary, which nothing is supposed to produce.

    A member's private sandbox copy has none by design. Any other
    game without one has no seats, owner or passcode on record, so every check treats it as a
    live match nobody may enter or administer, never as an open one.
    """
    return game_id in GAMES and game_id not in GAME_SUMMARIES and game_id not in PRIVATE_SANDBOXES


def is_private_sandbox(game_id: str | None) -> bool:
    """True when `game_id` names an ephemeral multiplayer hypothetical sandbox."""
    return bool(game_id and (game_id.startswith("sbx_") or game_id in PRIVATE_SANDBOXES))


def is_multiplayer_match(game_id: str) -> bool:
    """True for a game shared by several players, as opposed to a solo or saved sandbox.

    A game that lacks its summary counts as one, so its orders stay masked.
    """
    summary = GAME_SUMMARIES.get(game_id)
    if summary:
        return not summary.is_sandbox
    return lacks_summary(game_id)


def adjudication_lock(game_id: str) -> asyncio.Lock:
    """The lock a phase resolution holds, so a game never has two resolving at once.

    A lock binds to the event loop it first waits on, and the server has one, so the loop is only
    recorded to let a test that starts a fresh loop get a fresh lock.
    """
    loop = asyncio.get_running_loop()
    held = ADJUDICATION_LOCKS.get(game_id)
    if held is None or held[0] is not loop:
        held = (loop, asyncio.Lock())
        ADJUDICATION_LOCKS[game_id] = held
    return held[1]


def has_unsaved_work(game_id: str) -> bool:
    """True while memory holds a change to the game, phases, press, cursors, or stats record that
    Supabase has not stored yet."""
    return (
        game_id in UNSAVED_GAMES
        or game_id in PRESS_UNSAVED
        or has_unsaved_phases(game_id)
        or has_unsaved_press_cursors(game_id)
        or has_pending_result(game_id)
    )


def _compute_required_powers(state: GameState, summary: MultiplayerGameSummary) -> list[PowerId]:
    if is_game_over(state) or summary.status == "pregame":
        return []
    return get_required_finalizing_powers(state, summary)


def _drop_game_runtime_caches(game_id: str) -> None:
    from storage.completed_stats import COMPLETED_STATS_CACHE

    GAMES.pop(game_id, None)
    GAME_PASSCODES.pop(game_id, None)
    _LAST_PARTICIPANTS_SIG.pop(game_id, None)
    GAME_LAST_ACCESS.pop(game_id, None)
    SANDBOX_CHECKPOINTS.pop(game_id, None)
    SANDBOX_HISTORY_CHECKPOINTS.pop(game_id, None)
    SANDBOX_BRANCHES.pop(game_id, None)
    ADJUDICATION_LOCKS.pop(game_id, None)
    COMPLETED_STATS_CACHE.pop(game_id, None)
    clear_phase_tracking(game_id)
    clear_press_tracking(game_id)


def unload_game_state(game_id: str) -> None:
    """Drop heavy per-game state after an offline tick while keeping its lobby summary."""
    if has_unsaved_work(game_id):
        return
    _drop_game_runtime_caches(game_id)


def evict_game(game_id: str) -> None:
    """Forget everything held in memory for a game, including any private sandboxes of it."""
    _drop_game_runtime_caches(game_id)
    GAME_SUMMARIES.pop(game_id, None)
    GAME_DB_IDS.pop(game_id, None)
    GAME_WRITER.discard(game_id)
    PRIVATE_SANDBOXES.pop(game_id, None)
    PRIVATE_SANDBOX_TURNS.pop(game_id, None)
    for sandbox_id, (match_id, _) in list(PRIVATE_SANDBOXES.items()):
        if match_id == game_id:
            evict_game(sandbox_id)


def clear_ephemeral_sandboxes_for(game_id: str) -> None:
    """Erase all ephemeral hypothetical branches attached to `game_id`."""
    for sandbox_id, (match_id, _) in list(PRIVATE_SANDBOXES.items()):
        if match_id == game_id:
            evict_game(sandbox_id)
    SANDBOX_CHECKPOINTS[game_id] = None
    SANDBOX_HISTORY_CHECKPOINTS.pop(game_id, None)
    SANDBOX_BRANCHES.pop(game_id, None)


def sync_summary(game_id: str) -> None:
    """Copy the loaded game's public facts onto its lobby summary.

    A game whose map has been deleted keeps its last summary, so its owner can still see and
    delete it.
    """
    if game_id in GAME_SUMMARIES and game_id in GAMES:
        st = GAMES[game_id]
        topo = find_topology(st.map_id)
        if topo is None:
            return
        summary = GAME_SUMMARIES[game_id]
        summary.map_id = st.map_id
        summary.season = st.season
        summary.year = st.year
        summary.phase = st.phase
        summary.finalized_powers = list(st.finalized_powers)
        summary.surrendered_powers = list(st.surrendered_powers)
        summary.rules = st.rules.model_copy(deep=True)
        summary.board = BoardPreview(
            ownership=displayed_owners(
                st.ownership, topology=topo, inactive_powers=st.rules.inactive_powers
            ),
            units=[
                PreviewUnit(
                    power=u.power, unit_type=u.unit_type, province=u.province, coast=u.coast
                )
                for u in st.units
                if not u.is_dislodged
            ],
        )
        clock = st.timer
        running = clock is not None and clock.stage == TimerStage.RUNNING
        summary.deadline = clock.deadline if running else None
        if is_game_over(st):
            summary.status = "completed"
            summary.winner = st.winner
            summary.draw_powers = list(st.draw_powers)
            if not summary.completed_at:
                summary.completed_at = datetime.now(UTC).isoformat()
        elif summary.status == "completed":
            summary.status = "active" if len(summary.participants) >= 2 else "waiting"
            summary.winner = None
            summary.draw_powers = []
            summary.completed_at = None
            # Rollback, scenario reset: a game that is no longer won has no stats record.
            mark_result_removed(game_id)
        summary.required_powers = _compute_required_powers(st, summary)


async def _write_game_once(game_id: str) -> bool | None:
    state = GAMES.get(game_id)
    if not state:
        return None
    sync_summary(game_id)
    summary = GAME_SUMMARIES.get(game_id)
    sig = _participants_signature(summary, state)
    sync_seats = summary is not None and sig != _LAST_PARTICIPANTS_SIG.get(game_id)
    phase_count = current_phase_count(game_id)

    saved = await supabase.save_game_to_db(
        game_id=game_id,
        state=state,
        summary=summary,
        passcode=GAME_PASSCODES.get(game_id),
        current_phase_index=phase_count,
        sync_participants=sync_seats,
    )
    if game_id in supabase.DELETING_GAMES:
        return None
    if saved and sync_seats:
        _LAST_PARTICIPANTS_SIG[game_id] = sig
    if saved and has_unsaved_phases(game_id):
        from storage import phases as _phases_mod

        phases_ok = await _phases_mod.flush_phase_mutations(game_id)
        saved = saved and phases_ok
    if saved and has_pending_result(game_id):
        # After the game row, so the record's foreign key finds it.
        saved = await flush_result_mutation(game_id)
    return saved


async def persist_game(game_id: str) -> None:
    """Persist the game row, seat changes, incremental phase mutations, and the stats record."""
    if not supabase.is_persistence_enabled():
        return
    if game_id in PRIVATE_SANDBOXES or game_id in supabase.DELETING_GAMES:
        return
    if game_id not in GAMES:
        return
    await GAME_WRITER.save(
        game_id,
        _write_game_once,
        can_clear=lambda gid: not has_unsaved_phases(gid) and not has_pending_result(gid),
    )


async def load_saved_game(game_id: str) -> LoadedGame | None:
    """Read a game from Supabase, answering 503 rather than treating a failed read as no game."""
    try:
        return await supabase.load_game_from_db(game_id)
    except SupabaseUnavailable as ex:
        raise HTTPException(
            status_code=503,
            detail="Saved games are unavailable right now. Please try again shortly.",
        ) from ex


def cache_loaded_game(game_id: str, loaded: LoadedGame) -> GameState:
    """Hold a game read from Supabase in memory and return the copy every request must share."""
    if game_id in GAMES:
        return GAMES[game_id]
    state = loaded.state
    summary = loaded.summary
    history = loaded.history
    passcode = loaded.passcode
    phase_count = loaded.phase_count
    if loaded.db_id:
        GAME_DB_IDS[game_id] = loaded.db_id

    # Options are never saved (see DERIVED_STATE_FIELDS), so rebuild them from the board. A game
    # whose map has been deleted still loads, so it can be deleted, but has nothing to order.
    topo = find_topology(state.map_id)
    state.unit_options = (
        compute_unit_options(
            state.units,
            state.orders,
            state.phase,
            retreats=state.retreats,
            winner=is_game_over(state),
            topology=topo,
        )
        if topo is not None
        else {}
    )
    GAMES[game_id] = state
    if summary:
        hydrate_summary_profiles(summary)
        summary.required_powers = _compute_required_powers(state, summary)
        GAME_SUMMARIES[game_id] = summary
        _LAST_PARTICIPANTS_SIG[game_id] = _participants_signature(summary, state)
    set_loaded_phase_state(game_id, phase_count=phase_count, history=history)
    if passcode:
        GAME_PASSCODES[game_id] = passcode
    SANDBOX_CHECKPOINTS[game_id] = None
    touch_game(game_id)
    return state


async def ensure_game_loaded(game_id: str) -> GameState | None:
    """Return `GAMES[game_id]`, loading from Supabase on a cold miss, or None if not found."""
    if game_id in GAMES:
        touch_game(game_id)
        return GAMES[game_id]
    if supabase.is_persistence_enabled():
        loaded = await load_saved_game(game_id)
        if loaded is not None:
            return cache_loaded_game(game_id, loaded)
    return None


async def resolve_game(game_id: str) -> GameState:
    state = await ensure_game_loaded(game_id)
    if state is not None:
        return state
    raise HTTPException(status_code=404, detail=f"Game '{game_id}' not found.")


async def resolve_game_with_summary(
    game_id: str,
) -> tuple[GameState, MultiplayerGameSummary]:
    """Resolve a game and its lobby summary, raising 404 if either is missing."""
    game = await resolve_game(game_id)
    summary = GAME_SUMMARIES.get(game.game_id)
    if not summary:
        raise HTTPException(status_code=404, detail=f"Game lobby '{game.game_id}' not found.")
    return game, summary


async def delete_game_everywhere(game_id: str) -> bool:
    """Remove a game from Supabase (if persisted) and then evict it from memory.

    Returns False, keeping memory intact, when the database delete fails so callers do not report
    success for a row that would reload later (#1023). A finished game's stats record outlives it
    (`on delete set null`); any queued record mutation is flushed first so a won game is not lost
    and an un-won one does not linger.
    """
    from storage.press import PRESS_WRITER
    from storage.press_cursors import PRESS_CURSOR_WRITER

    _DELETING_DEPTH[game_id] = _DELETING_DEPTH.get(game_id, 0) + 1
    supabase.DELETING_GAMES.add(game_id)
    try:
        await GAME_WRITER.wait_if_running(game_id)
        await PRESS_WRITER.wait_if_running(game_id)
        await PRESS_CURSOR_WRITER.wait_if_running(game_id)
        if has_pending_result(game_id) and supabase.is_persistence_enabled():
            if not await flush_result_mutation(game_id):
                logger.warning(
                    "Could not save the stats record of '%s' before deleting it.", game_id
                )
        if supabase.is_persistence_enabled() and game_id not in PRIVATE_SANDBOXES:
            if not await supabase.delete_game_from_db(game_id):
                return False
        forget_game_result(game_id)
        evict_game(game_id)
        return True
    finally:
        remaining = _DELETING_DEPTH.get(game_id, 1) - 1
        if remaining <= 0:
            _DELETING_DEPTH.pop(game_id, None)
            supabase.DELETING_GAMES.discard(game_id)
        else:
            _DELETING_DEPTH[game_id] = remaining


def check_game_capacity() -> None:
    """Protect against resource exhaustion by LRU-unloading idle games before returning 429."""
    if len(GAMES) < MAX_ACTIVE_GAMES:
        return
    persisted = supabase.is_persistence_enabled()
    candidates = sorted(
        (GAME_LAST_ACCESS.get(gid, 0.0), gid)
        for gid in list(GAMES.keys())
        if gid not in PRIVATE_SANDBOXES
        and (s := GAME_SUMMARIES.get(gid)) is not None
        and not has_unsaved_work(gid)
        and not has_active_connections(gid)
        and (persisted or s.is_draft or s.status == "completed")
    )
    for _, gid in candidates:
        if len(GAMES) < MAX_ACTIVE_GAMES:
            return
        unload_game_state(gid) if persisted else evict_game(gid)
    if len(GAMES) >= MAX_ACTIVE_GAMES:
        for sbx_id in list(PRIVATE_SANDBOXES.keys()):
            evict_game(sbx_id)
    if len(GAMES) >= MAX_ACTIVE_GAMES:
        raise_game_capacity_exceeded()
