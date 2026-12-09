"""Unit tests for the LocalFileMapStore 4-layer Map Pack loader."""

import json
import xml.etree.ElementTree as ET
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

    for asset in ("background.svg", "foreground.svg"):
        data, mime = store.get_art_asset(DEFAULT_MAP_ID, asset)
        assert mime == "image/svg+xml"
        root = ET.fromstring(data.decode("utf-8"))  # noqa: S314 - trusted repo SVG asset
        assert root.tag == "{http://www.w3.org/2000/svg}svg"
        assert root.attrib.get("viewBox") == "0 0 1524 1357"

    bg_webp, bg_mime = store.get_art_asset(DEFAULT_MAP_ID, "background.webp")
    assert bg_mime == "image/webp"
    assert bg_webp[:4] == b"RIFF"
    assert bg_webp[8:12] == b"WEBP"

    ag_webp, ag_mime = store.get_art_asset("ancient_greece", "background.webp")
    assert ag_mime == "image/webp"
    assert ag_webp[:4] == b"RIFF"
    assert ag_webp[8:12] == b"WEBP"

    for pwr in nodes.powers:
        data, mime = store.get_art_asset(DEFAULT_MAP_ID, f"flags/{pwr.id.lower()}.svg")
        assert mime == "image/svg+xml"
        root = ET.fromstring(data.decode("utf-8"))  # noqa: S314 - trusted repo SVG asset
        assert root.tag == "{http://www.w3.org/2000/svg}svg"
        assert root.attrib.get("viewBox") == "0 0 60 40"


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


def _copy_europe_with_looks(tmp_path: Path, skins: list[dict]) -> LocalFileMapStore:
    src = LocalFileMapStore()
    map_dir = tmp_path / "looks_map"
    map_dir.mkdir()
    manifest = json.loads(src.get_manifest(DEFAULT_MAP_ID).model_dump_json(by_alias=True))
    manifest.update({"id": "looks_map", "skins": skins, "defaultSkin": None})
    (map_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    (map_dir / "style.json").write_bytes(src.get_style_bytes(DEFAULT_MAP_ID))
    return LocalFileMapStore(maps_dir=tmp_path)


def test_manifest_with_a_look_that_fits_the_style_loads(tmp_path: Path):
    store = _copy_europe_with_looks(
        tmp_path, [{"id": "survey", "name": "Survey", "style": {"theme": {"seaFill": "#a7b7b9"}}}]
    )
    assert store.get_manifest("looks_map").skins[0].id == "survey"


def test_manifest_with_a_broken_look_is_refused(tmp_path: Path):
    store = _copy_europe_with_looks(
        tmp_path,
        [{"id": "survey", "name": "Survey", "style": {"powers": {"ATHENS": {"color": "#000"}}}}],
    )
    with pytest.raises(InvalidMapAssetError, match="Map look 'survey'"):
        store.get_manifest("looks_map")
