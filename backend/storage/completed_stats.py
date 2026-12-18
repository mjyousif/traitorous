"""The War Ledger served to players, a finished game's stored stats record, and the small cache of
ledgers rebuilt for profiles when a finished game has no stored record (bot games, games won
before records existed and not yet backfilled). Profiles read stored records otherwise."""

import asyncio
import logging
from typing import Any

from domain.board import PowerId
from domain.game_state import GameState, MultiplayerGameSummary
from domain.press import PressMessage
from domain.stats import CampaignStatsResponse
from engine.game_over import is_game_over, result_key
from engine.game_record import (
    build_game_record,
    compute_full_ledger,
    compute_ledger_and_facts,
    is_stats_eligible,
)
from engine.stats import with_names_and_press
from engine.topology.registry import get_topology
from fastapi import HTTPException
from storage.game_results import mark_result, stored_ledger
from storage.phases import (
    GAME_HISTORY_LOADED,
    STATS_CACHE,
    _uses_db_phases,
    current_phase_count,
    ensure_history_loaded,
    hydrate_loaded_history,
    load_all_phases_from_db,
)
from storage.press import GAME_PRESS, press_of
from storage.profiles import resolve_participant_name
from storage.store import GAME_SUMMARIES, GAMES, persist_game, resolve_game
from storage.supabase import GAME_DB_IDS, SupabaseUnavailable

logger = logging.getLogger("diplomacy.server")

_MAX_COMPLETED_CACHE = 100
COMPLETED_STATS_CACHE: dict[str, tuple[tuple[Any, ...], CampaignStatsResponse]] = {}


def _player_names(game_id: str) -> dict[PowerId, str]:
    summary = GAME_SUMMARIES.get(game_id)
    if not summary:
        return {}
    return {part.power: resolve_participant_name(part) for part in summary.participants.values()}


async def _press_for_ledger(game: GameState) -> list[PressMessage] | None:
    """All of a game's press once it is over (it counts toward Silver Tongue), else None."""
    if not is_game_over(game):
        return None
    try:
        return await press_of(game.game_id, all_powers=get_topology(game.map_id).powers)
    except SupabaseUnavailable:
        return GAME_PRESS.get(game.game_id, [])


def _stats_cache_key(
    game: GameState,
    player_names: dict[PowerId, str],
    press_messages: list[PressMessage] | None,
) -> tuple[Any, ...]:
    return (
        current_phase_count(game.game_id),
        game.board_revision,
        result_key(game),
        tuple(sorted(player_names.items())),
        tuple(sorted(game.surrendered_powers)),
        len(press_messages) if press_messages is not None else None,
    )


async def _anonymous_ledger(game: GameState) -> CampaignStatsResponse:
    """The ledger with no names or press. A won match's comes from its stored record while that
    is fresh; otherwise it is rebuilt, and the record re-stored."""
    gid = game.game_id
    summary = GAME_SUMMARIES.get(gid)
    if not is_game_over(game) or not is_stats_eligible(gid, summary):
        ledger, _ = compute_ledger_and_facts(await ensure_history_loaded(gid), game)
        return ledger

    try:
        stored = await stored_ledger(gid)
    except SupabaseUnavailable as ex:
        logger.warning("Could not read the stats record of '%s': %s", gid, ex)
        ledger, _ = compute_ledger_and_facts(await ensure_history_loaded(gid), game)
        return ledger
    if stored is not None and stored.is_fresh(current_phase_count(gid), game.winner):
        return stored.ledger

    # Missing (won before records existed, or a write was lost) or stale (rolled back and
    # won again, a board edit after the win, an older record version): record it again.
    record = build_game_record(await ensure_history_loaded(gid), game, summary)
    mark_result(gid, record)
    await persist_game(gid)
    return record.ledger


async def campaign_stats(game: GameState) -> CampaignStatsResponse:
    """The War Ledger as `/api/history/stats` serves it: player names set and, once the game has a
    winner, press counted. Cached in `STATS_CACHE` until anything it depends on changes, so long
    campaigns are not re-adjudicated on repeat requests (see issue #401)."""
    names = _player_names(game.game_id)
    press_messages = await _press_for_ledger(game)
    key = _stats_cache_key(game, names, press_messages)
    cached = STATS_CACHE.get(game.game_id)
    if cached is not None and cached[0] == key:
        return cached[1]
    stats = with_names_and_press(await _anonymous_ledger(game), game, names, press_messages)
    STATS_CACHE[game.game_id] = (key, stats)
    return stats


async def record_completion(game: GameState) -> None:
    """Store a just-won game's stats record, and warm the ledger cache from the same pass so the
    Game Over modal costs nothing more. Best effort: a failure is logged, and the next ledger
    read records the game instead."""
    gid = game.game_id
    summary = GAME_SUMMARIES.get(gid)
    if not is_stats_eligible(gid, summary):
        return
    try:
        record = build_game_record(await ensure_history_loaded(gid), game, summary)
        mark_result(gid, record)
        names = _player_names(gid)
        press_messages = await _press_for_ledger(game)
        STATS_CACHE[gid] = (
            _stats_cache_key(game, names, press_messages),
            with_names_and_press(record.ledger, game, names, press_messages),
        )
    except Exception:
        logger.exception("Could not record the statistics of '%s'.", gid)


def _cache_completed_stats(
    game_id: str, key: tuple[Any, ...], stats: CampaignStatsResponse
) -> None:
    if game_id not in COMPLETED_STATS_CACHE and len(COMPLETED_STATS_CACHE) >= _MAX_COMPLETED_CACHE:
        oldest = next(iter(COMPLETED_STATS_CACHE))
        COMPLETED_STATS_CACHE.pop(oldest, None)
    COMPLETED_STATS_CACHE[game_id] = (key, stats)


async def get_completed_game_stats(
    game_id: str,
    summary: MultiplayerGameSummary,
) -> CampaignStatsResponse | None:
    """A completed game's ledger, rebuilt from its history: the profile fallback for a game with no
    stored record. Cached (bounded) while fresh."""
    prefetched_history: list[GameState] | None = None
    if (
        game_id not in GAMES
        and game_id in GAME_DB_IDS
        and game_id not in GAME_HISTORY_LOADED
        and _uses_db_phases(game_id)
    ):
        try:
            game, prefetched_history = await asyncio.gather(
                resolve_game(game_id),
                load_all_phases_from_db(game_id),
            )
            # Hydrate AFTER resolve_game: cache_loaded_game calls set_loaded_phase_state(history=None).
            prefetched_history = hydrate_loaded_history(game_id, prefetched_history)
        except (HTTPException, SupabaseUnavailable):
            return None
    else:
        try:
            game = await resolve_game(game_id)
        except HTTPException:
            return None

    player_names: dict[PowerId, str] = {
        part.power: resolve_participant_name(part) for part in summary.participants.values()
    }
    phase_count = current_phase_count(game_id)
    key: tuple[Any, ...] = (
        phase_count,
        game.board_revision,
        result_key(game),
        tuple(sorted(game.surrendered_powers)),
    )

    cached = COMPLETED_STATS_CACHE.get(game_id)
    if cached is not None and cached[0] == key:
        return cached[1]

    history_cached = STATS_CACHE.get(game_id)
    if (
        history_cached is not None
        and len(history_cached[0]) >= 3
        and history_cached[0][:3] == key[:3]
    ):
        _cache_completed_stats(game_id, key, history_cached[1])
        return history_cached[1]

    if prefetched_history is not None:
        history = prefetched_history
    else:
        try:
            history = await ensure_history_loaded(game_id)
        except (HTTPException, SupabaseUnavailable):
            return None

    stats = compute_full_ledger(history, game, player_names=player_names)
    _cache_completed_stats(game_id, key, stats)
    return stats
