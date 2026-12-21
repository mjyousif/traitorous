"""`get_topology` serves warm maps from memory without querying the `MapStore` (#789)."""

from unittest.mock import MagicMock, patch

from domain.ids import DEFAULT_MAP_ID
from engine.topology.registry import clear_topology_cache, get_topology, invalidate_topology
from storage import map_store


def test_warm_topology_does_not_hit_map_store_until_invalidated():
    clear_topology_cache()
    real_store = map_store.get_map_store()
    manifest = real_store.get_manifest(DEFAULT_MAP_ID)
    nodes = real_store.get_nodes(DEFAULT_MAP_ID)

    fake_store = MagicMock()
    fake_store.get_manifest.return_value = manifest
    fake_store.get_nodes.return_value = nodes

    try:
        with patch.object(map_store, "get_map_store", return_value=fake_store):
            first = get_topology(DEFAULT_MAP_ID)
            second = get_topology(DEFAULT_MAP_ID)
            assert first is second
            assert fake_store.get_manifest.call_count == 1
            assert fake_store.get_nodes.call_count == 1

            invalidate_topology(DEFAULT_MAP_ID)
            third = get_topology(DEFAULT_MAP_ID)
            assert third is not first
            assert fake_store.get_manifest.call_count == 2
            assert fake_store.get_nodes.call_count == 2
    finally:
        clear_topology_cache()
