"""Cached per-map BoardTopology lookup backed by the active MapStore."""

import time

from domain.game_rules import GameRules
from domain.ids import DEFAULT_MAP_ID
from engine.topology.board import BoardTopology
from storage import map_store

_TOPOLOGY_CACHE: dict[str, BoardTopology] = {}
_MISSING_TTL_SECONDS = 60.0
# When each map was last found missing, so a list holding its games does not look it up every time.
_MISSING_SINCE: dict[str, float] = {}


def get_topology(map_id: str = DEFAULT_MAP_ID) -> BoardTopology:
    """Return the cached BoardTopology for `map_id`, loading once until invalidated.

    Checking `_TOPOLOGY_CACHE` before touching the `MapStore` keeps hot gameplay routes
    (such as `POST /api/order`) from paying for `map_packs_meta` TTL refreshes (#789).
    Studio write endpoints call `invalidate_topology(map_id)` after updating a map.
    """
    cached = _TOPOLOGY_CACHE.get(map_id)
    if cached is not None:
        return cached
    store = map_store.get_map_store()
    manifest = store.get_manifest(map_id)
    nodes = store.get_nodes(map_id)
    topology = BoardTopology.from_map_pack(manifest, nodes)
    _TOPOLOGY_CACHE[map_id] = topology
    return topology


def find_topology(map_id: str) -> BoardTopology | None:
    """The topology for `map_id`, or None when its map pack no longer exists.

    For code that walks many games: a custom map can be deleted while sandboxes still use it, and
    one such game must not fail the rest.
    """
    missing_since = _MISSING_SINCE.get(map_id)
    if missing_since is not None:
        if time.monotonic() - missing_since < _MISSING_TTL_SECONDS:
            return None
        _MISSING_SINCE.pop(map_id, None)
    try:
        return get_topology(map_id)
    except (map_store.MapNotFoundError, map_store.InvalidMapAssetError):
        _MISSING_SINCE[map_id] = time.monotonic()
        return None


def seat_count(map_id: str, rules: GameRules) -> int | None:
    """How many countries a match on `map_id` plays with, or None when its map no longer exists."""
    topology = find_topology(map_id)
    return len(rules.powers_in_play(topology.powers)) if topology else None


def invalidate_topology(map_id: str) -> None:
    """Evict a single cached BoardTopology entry so edits take effect immediately."""
    _TOPOLOGY_CACHE.pop(map_id, None)
    _MISSING_SINCE.pop(map_id, None)


def clear_topology_cache() -> None:
    """Clear cached BoardTopology instances (used by tests and map reloads)."""
    _TOPOLOGY_CACHE.clear()
    _MISSING_SINCE.clear()
