"""Checks whether a custom Map Pack is referenced by any multiplayer match.

Solo sandboxes (`SANDBOX`) and unpromoted drafts (`DRAFT`) never lock a map so authors can
freely playtest drafts before and after publishing. Finished `PUBLIC`/`PRIVATE` matches keep
the map locked so historical turns remain valid.
"""

from collections.abc import Iterable
from urllib.parse import quote

import httpx
from storage import store as game_store
from storage.supabase_http import (
    SupabaseUnavailable,
    get_headers,
    get_supabase_url,
    is_persistence_enabled,
)

_QUERY_TIMEOUT_SECONDS = 5.0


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
    encoded = ",".join(quote(mid, safe="") for mid in sorted(map_ids))
    url = (
        f"{get_supabase_url()}/rest/v1/multiplayer_games"
        f"?select=map_id&map_id=in.({encoded})&game_type=in.(PUBLIC,PRIVATE)"
    )
    try:
        resp = httpx.get(url, headers=get_headers(), timeout=_QUERY_TIMEOUT_SECONDS)
    except httpx.HTTPError as ex:
        raise SupabaseUnavailable(f"Failed to check map usage: {ex}") from ex
    if resp.status_code != 200:
        raise SupabaseUnavailable(
            f"multiplayer_games map usage query failed (HTTP {resp.status_code})."
        )
    rows = resp.json()
    if not isinstance(rows, list):
        raise SupabaseUnavailable("Unexpected response checking map usage.")
    return {str(row["map_id"]) for row in rows if isinstance(row, dict) and row.get("map_id")}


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
