"""Bounded cache and loader for completed match War Ledger stats (used by profile aggregation)."""

from typing import Any

from domain.board import Power
from domain.game_state import MultiplayerGameSummary
from domain.stats import CampaignStatsResponse
from engine.stats import compute_campaign_stats
from fastapi import HTTPException
from storage.phases import STATS_CACHE, current_phase_count, ensure_history_loaded
from storage.profiles import resolve_participant_name
from storage.store import resolve_game
from storage.supabase import SupabaseUnavailable

_MAX_COMPLETED_CACHE = 500
COMPLETED_STATS_CACHE: dict[str, tuple[tuple[Any, ...], CampaignStatsResponse]] = {}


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
    """Return `CampaignStatsResponse` for a completed game, using bounded cache when fresh."""
    try:
        game = await resolve_game(game_id)
    except HTTPException:
        return None

    player_names: dict[Power, str] = {
        part.power: resolve_participant_name(part) for part in summary.participants.values()
    }
    phase_count = current_phase_count(game_id)
    key: tuple[Any, ...] = (
        phase_count,
        game.board_revision,
        game.winner.value if game.winner else None,
        tuple(sorted(p.value for p in game.surrendered_powers)),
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

    try:
        history = await ensure_history_loaded(game_id)
    except (HTTPException, SupabaseUnavailable):
        return None

    stats = compute_campaign_stats(history, game, player_names=player_names)
    _cache_completed_stats(game_id, key, stats)
    return stats
