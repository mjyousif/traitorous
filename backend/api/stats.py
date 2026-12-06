"""The public Statistics page: numbers across every finished multiplayer match (`/api/stats/global`).

Anyone may read it, signed in or not. It is built only from stored game records, which hold no
user ids or names, and `engine.global_stats` hides every row built from fewer than three games,
so nothing on it points back to a game or a player.

A shaped page is cached per map and reused while `RESULTS_GENERATION` is unchanged (it goes up
whenever a record is written, removed or detached) and younger than `CACHE_TTL_SECONDS`. When
Supabase cannot be read, the last page is served stale, or 503 if there is none.
"""

import logging
import time

from domain.global_stats import GlobalStatsResponse
from domain.ids import DEFAULT_MAP_ID
from engine.global_stats import shape_global_stats, sum_records
from fastapi import APIRouter, HTTPException, Query, Response
from storage import game_results
from storage.supabase_http import SupabaseUnavailable, is_persistence_enabled

logger = logging.getLogger("diplomacy.stats")

router = APIRouter(tags=["Statistics"])

CACHE_TTL_SECONDS = 600
CACHE_MAX_MAPS = 32
CACHE_CONTROL = "public, max-age=60"

# map_id -> (RESULTS_GENERATION it was built at, monotonic time built, the page).
GLOBAL_STATS_CACHE: dict[str, tuple[int, float, GlobalStatsResponse]] = {}


def _remember(map_id: str, generation: int, page: GlobalStatsResponse) -> None:
    if map_id not in GLOBAL_STATS_CACHE and len(GLOBAL_STATS_CACHE) >= CACHE_MAX_MAPS:
        oldest = min(GLOBAL_STATS_CACHE, key=lambda k: GLOBAL_STATS_CACHE[k][1])
        GLOBAL_STATS_CACHE.pop(oldest, None)
    GLOBAL_STATS_CACHE[map_id] = (generation, time.monotonic(), page)


@router.get(
    "/api/stats/global",
    response_model=GlobalStatsResponse,
    summary="Statistics across every finished multiplayer match",
)
async def get_global_stats(
    response: Response,
    map_id: str = Query(default=DEFAULT_MAP_ID, pattern=r"^[a-z0-9_-]{1,64}$"),
) -> GlobalStatsResponse:
    response.headers["Cache-Control"] = CACHE_CONTROL
    # Read before any await: a record written meanwhile leaves this page marked stale.
    generation = game_results.RESULTS_GENERATION
    cached = GLOBAL_STATS_CACHE.get(map_id)
    if (
        cached is not None
        and cached[0] == generation
        and time.monotonic() - cached[1] < CACHE_TTL_SECONDS
    ):
        return cached[2]

    if is_persistence_enabled():
        try:
            sums = await game_results.load_global_sums(map_id)
        except SupabaseUnavailable as ex:
            logger.warning("Could not read global stats for '%s': %s", map_id, ex)
            if cached is not None:
                return cached[2]
            raise HTTPException(
                status_code=503, detail="Statistics are unavailable right now."
            ) from ex
    else:
        sums = sum_records(r for r in game_results.local_records() if r.map_id == map_id)

    page = shape_global_stats(sums, map_id)
    _remember(map_id, generation, page)
    return page
