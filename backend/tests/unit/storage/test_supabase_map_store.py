"""Unit tests for `SupabaseMapStore` metadata projection, JSONB reads, caching, and fallback."""

import json
import os
from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx
import pytest
from domain.board import ProvinceType, UnitType
from domain.map_look import MapThemeDef, NameTypographyDef
from domain.map_pack import (
    ArtLayerRef,
    GeometryLayer,
    MapArtLayers,
    MapLayerRefs,
    MapManifest,
    MapSkinDef,
    MapSkinStylePatch,
    MapViewBox,
    NodeLayer,
    OpeningsLayer,
    PowerIdentity,
    PowerStyleDef,
    ProvinceNodeDef,
    ProvinceStyleDef,
    StartingUnitDef,
    StyleLayer,
)
from domain.map_skins import find_skin
from storage.map_store import InvalidMapAssetError, LocalFileMapStore, MapNotFoundError
from storage.map_store_codec import MANIFEST_SELECT, manifest_from_row
from storage.supabase_map_store import SupabaseMapStore

ENV = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}


def _sample_layers() -> tuple[MapManifest, NodeLayer, GeometryLayer, StyleLayer, OpeningsLayer]:
    manifest = MapManifest(
        id="mini_sea",
        name="Mini Sea",
        view_box=MapViewBox(width=100, height=100),
        victory_centers=2,
        start_season="Spring",
        start_year=1901,
        layers=MapLayerRefs(
            nodes="nodes.json",
            geometry="geometry.json",
            style="style.json",
            art=MapArtLayers(),
        ),
    )
    nodes = NodeLayer(
        powers=[
            PowerIdentity(id="ALPHA", name="Alpha", short_name="Alpha", adjective="Alpha"),
            PowerIdentity(id="BETA", name="Beta", short_name="Beta", adjective="Beta"),
        ],
        provinces={
            "AAA": ProvinceNodeDef(
                id="AAA",
                name="Alpha Home",
                type=ProvinceType.LAND,
                is_supply_center=True,
                home_power="ALPHA",
            ),
            "BBB": ProvinceNodeDef(
                id="BBB",
                name="Beta Home",
                type=ProvinceType.LAND,
                is_supply_center=True,
                home_power="BETA",
            ),
        },
        starting_units=[
            StartingUnitDef(id="ALP_A_AAA", power="ALPHA", unit_type=UnitType.ARMY, province="AAA"),
        ],
    )
    geometry = GeometryLayer(provinces={}, impassable_shapes=[])
    typography = NameTypographyDef(
        font_style="normal", font_weight=600, uppercase=False, halo=False
    )
    style = StyleLayer(
        theme=MapThemeDef(
            parchment="#eee",
            neutral_fill="#ddd",
            neutral_hover_fill="#ccc",
            sea_fill="#abc",
            default_fill_opacity=0.6,
            default_hover_opacity=0.7,
            default_shift_opacity=0.8,
        ),
        typography={t: typography for t in ProvinceType},
        powers={
            "ALPHA": PowerStyleDef(
                color="#f00", fill_color="#f00", border_color="#900", light_bg="#fee"
            ),
            "BETA": PowerStyleDef(
                color="#00f", fill_color="#00f", border_color="#009", light_bg="#eef"
            ),
        },
        provinces={"AAA": ProvinceStyleDef(unit=(10, 10)), "BBB": ProvinceStyleDef(unit=(80, 80))},
    )
    return manifest, nodes, geometry, style, OpeningsLayer()


def test_list_manifests_projects_metadata_and_caches_per_map():
    manifest, *_ = _sample_layers()
    client = MagicMock(spec=httpx.Client)
    client.get.return_value = httpx.Response(
        200,
        json=[
            {
                "id": manifest.id,
                "schema_version": 1,
                "version": "1.0.0",
                "name": "Mini Sea",
                "view_box": {"x": 0, "y": 0, "width": 100, "height": 100},
                "victory_centers": 2,
                "start_season": "Spring",
                "start_year": 1901,
                "art_manifest": {},
                "has_openings": False,
            }
        ],
    )
    store = SupabaseMapStore(client=client, ttl_seconds=60.0)
    with patch.dict(os.environ, ENV):
        first = store.list_manifests()
        second = store.list_manifests()
        got = store.get_manifest("mini_sea")

    assert [m.id for m in first] == ["mini_sea"]
    assert second[0].victory_centers == 2
    assert got.name == "Mini Sea"
    # Each read first checks the pack's version (its metadata); the manifest was read once.
    assert len(_reads(client, "select=id,schema_version,")) == 1

    store.invalidate_cache("mini_sea")
    with patch.dict(os.environ, ENV):
        store.get_manifest("mini_sea")
    assert len(_reads(client, "select=id,schema_version,")) == 2


def _reads(client: MagicMock, marker: str) -> list[str]:
    return [c.args[0] for c in client.get.call_args_list if marker in c.args[0]]


def test_single_column_jsonb_reads_and_art_storage_vs_cdn():
    _, nodes, geometry, style, openings = _sample_layers()
    client = MagicMock(spec=httpx.Client)
    columns = {
        "nodes": nodes.model_dump(by_alias=True),
        "geometry": geometry.model_dump(by_alias=True),
        "style": style.model_dump(by_alias=True),
        "openings": openings.model_dump(by_alias=True),
    }

    def answer(url: str, headers=None) -> httpx.Response:
        if "/storage/v1/object/" in url:
            return httpx.Response(200, content=b"<svg>flag</svg>")
        if "select=author_id,is_public,updated_at" in url:
            return httpx.Response(200, json=[{"is_public": True, "updated_at": "2026-12-01"}])
        column = url.rsplit("select=", 1)[1]
        return httpx.Response(200, json=[{column: columns[column]}])

    client.get.side_effect = answer
    store = SupabaseMapStore(client=client, ttl_seconds=60.0, assets_base_url="")
    with patch.dict(os.environ, ENV):
        loaded_nodes = store.get_nodes("mini_sea")
        assert len(loaded_nodes.powers) == 2
        assert json.loads(store.get_geometry_bytes("mini_sea")) == {
            "crop": None,
            "impassableShapes": [],
            "provinces": {},
        }
        assert "theme" in json.loads(store.get_style_bytes("mini_sea"))
        assert json.loads(store.get_openings_bytes("mini_sea")) == {"openings": []}
        body, mime = store.get_art_asset("mini_sea", "art/flags/alpha.svg")
        assert body == b"<svg>flag</svg>"
        assert mime == "image/svg+xml"

    urls = [call.args[0] for call in client.get.call_args_list if "updated_at" not in call.args[0]]
    assert "select=nodes" in urls[0]
    assert "select=geometry" in urls[1]
    assert "select=style" in urls[2]
    assert "select=openings" in urls[3]
    assert "/storage/v1/object/map-assets/mini_sea/flags/alpha.svg" in urls[4]

    cdn_client = MagicMock(spec=httpx.Client)
    cdn_client.get.return_value = httpx.Response(200, content=b"PNG")
    cdn_store = SupabaseMapStore(client=cdn_client, assets_base_url="https://cdn.example.com/maps")
    data, mime = cdn_store.get_art_asset("mini_sea", "bg.png")
    assert data == b"PNG" and mime == "image/png"
    assert cdn_client.get.call_args.args[0] == "https://cdn.example.com/maps/mini_sea/bg.png"


def test_path_traversal_and_local_fallback(tmp_path: Path):
    client = MagicMock(spec=httpx.Client)
    client.get.return_value = httpx.Response(500, text="db down")
    repo_maps = Path(__file__).resolve().parents[4] / "maps"
    store = SupabaseMapStore(
        fallback=LocalFileMapStore(repo_maps),
        client=client,
        ttl_seconds=60.0,
    )

    with pytest.raises(InvalidMapAssetError):
        store.get_manifest("../etc/passwd")
    with pytest.raises(InvalidMapAssetError):
        store.get_art_asset("europe_1901", "../../secrets.svg")
    with pytest.raises(InvalidMapAssetError):
        store.get_art_asset("europe_1901", "script.js")

    with patch.dict(os.environ, ENV):
        fallback_manifest = store.get_manifest("europe_1901")
    assert fallback_manifest.id == "europe_1901"

    no_fallback = SupabaseMapStore(client=client)
    client.get.return_value = httpx.Response(200, json=[])
    with patch.dict(os.environ, ENV), pytest.raises(MapNotFoundError):
        no_fallback.get_manifest("unknown_map")


def test_upsert_map_pack_sets_updated_at_and_merge_duplicates():
    manifest, nodes, geometry, style, openings = _sample_layers()
    client = MagicMock(spec=httpx.Client)
    client.post.return_value = httpx.Response(201)
    store = SupabaseMapStore(client=client, ttl_seconds=60.0)

    with patch.dict(os.environ, ENV):
        store.upsert_map_pack(manifest, nodes, geometry, style, openings)

    client.post.assert_called_once()
    call = client.post.call_args
    assert call.args[0] == "https://proj.supabase.co/rest/v1/map_packs?on_conflict=id"
    assert call.kwargs["headers"]["Prefer"] == "resolution=merge-duplicates,return=minimal"
    payload = call.kwargs["json"]
    assert payload["id"] == "mini_sea"
    assert isinstance(payload["updated_at"], str)
    assert "T" in payload["updated_at"]


def test_a_maps_looks_survive_the_round_trip_through_map_packs():
    """Production reads map packs from `public.map_packs`, so a look the row drops is never drawn."""
    manifest, nodes, geometry, style, openings = _sample_layers()
    manifest = manifest.model_copy(
        update={
            "skins": [
                MapSkinDef(id="classic", name="Classic"),
                MapSkinDef(
                    id="lamplit",
                    name="Lamplit",
                    themes=["1901"],
                    art=MapArtLayers(
                        background=ArtLayerRef(kind="image", asset="art/skins/lamplit/paper.webp")
                    ),
                    style=MapSkinStylePatch(theme={"seaFill": "#1b1611"}),
                ),
            ],
            "default_skin": "classic",
        }
    )
    client = MagicMock(spec=httpx.Client)
    client.post.return_value = httpx.Response(201)
    store = SupabaseMapStore(client=client, ttl_seconds=60.0)
    with patch.dict(os.environ, ENV):
        store.upsert_map_pack(manifest, nodes, geometry, style, openings)
    row = client.post.call_args.kwargs["json"]

    # The manifest read selects the look columns and rebuilds the same looks from them.
    selected = set(MANIFEST_SELECT.split(","))
    assert {"skins", "default_skin"} <= selected
    read_back = manifest_from_row({k: v for k, v in row.items() if k in selected})
    assert read_back.skins == manifest.skins
    assert read_back.default_skin == "classic"
    assert find_skin(read_back, "1901").id == "lamplit"


def test_a_row_saved_before_looks_existed_reads_as_a_map_without_looks():
    manifest, *_ = _sample_layers()
    row = {
        "id": "mini_sea",
        "name": "Mini Sea",
        "view_box": manifest.view_box.model_dump(by_alias=True),
        "art_manifest": {},
        "skins": None,
        "default_skin": None,
    }
    read_back = manifest_from_row(row)
    assert read_back.skins == []
    assert read_back.default_skin is None
