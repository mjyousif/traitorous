"""Cached per-map BoardTopology lookup backed by the active MapStore."""

from domain.ids import DEFAULT_MAP_ID
from engine.topology.board import BoardTopology
from storage import map_store

_TOPOLOGY_CACHE: dict[str, BoardTopology] = {}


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


def invalidate_topology(map_id: str) -> None:
    """Evict a single cached BoardTopology entry so edits take effect immediately."""
    _TOPOLOGY_CACHE.pop(map_id, None)


def clear_topology_cache() -> None:
    """Clear cached BoardTopology instances (used by tests and map reloads)."""
    _TOPOLOGY_CACHE.clear()
