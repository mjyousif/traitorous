"""Unit tests for the LocalFileMapStore 4-layer Map Pack loader."""

import json
from pathlib import Path

import pytest
from storage.map_store import (
    DEFAULT_MAP_ID,
    InvalidMapAssetError,
    LocalFileMapStore,
    MapNotFoundError,
)


def test_list_and_load_europe_1901_pack():
    store = LocalFileMapStore()
    manifests = store.list_manifests()
    assert any(m.id == DEFAULT_MAP_ID for m in manifests)

    manifest = store.get_manifest(DEFAULT_MAP_ID)
    assert manifest.name == "Europe 1901 (Classic)"
    assert manifest.view_box.width == 1524
    assert manifest.view_box.height == 1357
    assert manifest.victory_centers == 18

    nodes = store.get_nodes(DEFAULT_MAP_ID)
    assert len(nodes.powers) == 7
    assert len(nodes.provinces) == 76
    assert sum(1 for p in nodes.provinces.values() if p.is_supply_center) == 34
    assert len(nodes.starting_units) == 22

    geom = json.loads(store.get_geometry_bytes(DEFAULT_MAP_ID))
    assert len(geom["provinces"]) == 76
    assert len(geom["impassableShapes"]) == 10

    style = json.loads(store.get_style_bytes(DEFAULT_MAP_ID))
    assert len(style["provinces"]) == 76
    assert len(style["coastTags"]) == 6
    assert style["powers"]["ENGLAND"]["fillOpacity"] == 0.65

    openings = json.loads(store.get_openings_bytes(DEFAULT_MAP_ID))
    assert len(openings["openings"]) == 53

    for asset in ("defs.svg", "background.svg", "foreground.svg"):
        data, mime = store.get_art_asset(DEFAULT_MAP_ID, asset)
        assert mime == "image/svg+xml"
        assert len(data) > 0

    for pwr in nodes.powers:
        data, mime = store.get_art_asset(DEFAULT_MAP_ID, f"flags/{pwr.id.lower()}.svg")
        assert mime == "image/svg+xml"
        assert b"<svg" in data


def test_map_store_rejects_invalid_ids_and_traversal():
    store = LocalFileMapStore()
    with pytest.raises(InvalidMapAssetError):
        store.get_manifest("../etc")

    with pytest.raises(MapNotFoundError):
        store.get_manifest("nonexistent_map")

    with pytest.raises(InvalidMapAssetError):
        store.get_art_asset(DEFAULT_MAP_ID, "../../backend/main.py")

    with pytest.raises(InvalidMapAssetError):
        store.get_art_asset(DEFAULT_MAP_ID, "flags/malicious.exe")

    with pytest.raises(MapNotFoundError):
        store.get_art_asset(DEFAULT_MAP_ID, "flags/missing.svg")


def test_openings_fallback_when_map_has_no_openings(tmp_path: Path):
    map_dir = tmp_path / "mini_map"
    map_dir.mkdir()
    (map_dir / "manifest.json").write_text(
        json.dumps(
            {
                "schemaVersion": 1,
                "id": "mini_map",
                "name": "Mini",
                "viewBox": {"x": 0, "y": 0, "width": 100, "height": 100},
                "victoryCenters": 2,
                "layers": {
                    "nodes": "nodes.json",
                    "geometry": "geometry.json",
                    "style": "style.json",
                },
            }
        ),
        encoding="utf-8",
    )
    store = LocalFileMapStore(maps_dir=tmp_path)
    assert json.loads(store.get_openings_bytes("mini_map")) == {"openings": []}
