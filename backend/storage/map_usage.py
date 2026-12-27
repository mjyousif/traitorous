"""Checks whether a custom Map Pack is referenced by any multiplayer match.

Solo sandboxes (`SANDBOX`) and unpromoted drafts (`DRAFT`) never lock a map so authors can
freely playtest drafts before and after publishing. Finished `PUBLIC`/`PRIVATE` matches keep
the map locked so historical turns remain valid.
"""

from collections.abc import Iterable

from storage import store as game_store
from storage.postgrest import encode_in_list, sync_postgrest_get_list
from storage.supabase_http import (
    SupabaseUnavailable,
    get_supabase_url,
    is_persistence_enabled,
)

_QUERY_TIMEOUT_SECONDS = 10.0
_MAP_USAGE_CHUNK_SIZE = 100


def _in_memory_locked_ids(map_ids: set[str]) -> set[str]:
    if not map_ids:
        return set()
    locked: set[str] = set()
    for summary in list(game_store.GAME_SUMMARIES.values()):
        if not summary.is_sandbox and summary.map_id in map_ids:
            locked.add(summary.map_id)
    return locked


def _db_locked_ids(map_ids: set[str]) -> set[str]:
    if not map_ids or not is_persistence_enabled():
        return set()
    ordered = sorted(map_ids)
    base_url = f"{get_supabase_url()}/rest/v1/multiplayer_games"
    locked: set[str] = set()
    for i in range(0, len(ordered), _MAP_USAGE_CHUNK_SIZE):
        chunk = ordered[i : i + _MAP_USAGE_CHUNK_SIZE]
        url = (
            f"{base_url}?select=map_id"
            f"&map_id=in.{encode_in_list(chunk)}"
            f"&game_type=in.(PUBLIC,PRIVATE)"
        )
        rows = sync_postgrest_get_list(
            "map_usage_locked_ids",
            url,
            timeout=_QUERY_TIMEOUT_SECONDS,
            error_cls=SupabaseUnavailable,
        )
        for row in rows:
            if isinstance(row, dict) and row.get("map_id"):
                locked.add(str(row["map_id"]))
    return locked


def map_ids_with_multiplayer_games(map_ids: Iterable[str]) -> set[str]:
    """Return the subset of `map_ids` referenced by at least one `PUBLIC`/`PRIVATE` match."""
    targets = set(map_ids)
    if not targets:
        return set()
    locked = _in_memory_locked_ids(targets)
    remaining = targets - locked
    if remaining:
        locked |= _db_locked_ids(remaining)
    return locked


def has_multiplayer_games(map_id: str) -> bool:
    """Return True when at least one `PUBLIC`/`PRIVATE` match references `map_id`.

    Raises `SupabaseUnavailable` when persistence is enabled and the check cannot complete,
    so callers fail closed instead of assuming zero matches exist.
    """
    return bool(map_ids_with_multiplayer_games((map_id,)))
