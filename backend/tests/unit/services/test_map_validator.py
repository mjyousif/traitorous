"""Unit tests for full Map Pack structural, graph, geometry, and rules engine validation."""

import pytest
from domain.board import ProvinceType, UnitType
from domain.map_look import MapThemeDef, NameTypographyDef
from domain.map_pack import (
    ArtLayerRef,
    CoastTagDef,
    GeometryLayer,
    MapArtLayers,
    MapLayerRefs,
    MapManifest,
    MapViewBox,
    NodeLayer,
    PowerIdentity,
    PowerStyleDef,
    ProvinceBorderGeometry,
    ProvinceNodeDef,
    ProvinceStyleDef,
    StartingUnitDef,
    StyleLayer,
)
from engine.godip.process import GodipError, GodipUnavailableError
from engine.godip.protocol import MapProblem
from services import map_validator
from services.map_validator import validate_map_pack


def _valid_pack() -> tuple[MapManifest, NodeLayer, GeometryLayer, StyleLayer]:
    manifest = MapManifest(
        id="test_aegean",
        name="Test Aegean",
        view_box=MapViewBox(width=400, height=300),
        victory_centers=3,
        start_season="Spring",
        start_year=431,
        layers=MapLayerRefs(
            nodes="nodes.json",
            geometry="geometry.json",
            style="style.json",
            art=MapArtLayers(),
        ),
    )
    nodes = NodeLayer(
        powers=[
            PowerIdentity(id="ATHENS", name="Athens", short_name="Athens", adjective="Athenian"),
            PowerIdentity(id="SPARTA", name="Sparta", short_name="Sparta", adjective="Spartan"),
        ],
        provinces={
            "ATH": ProvinceNodeDef(
                id="ATH",
                name="Attica",
                type=ProvinceType.COAST,
                is_supply_center=True,
                home_power="ATHENS",
                army_adj=["BOE"],
                fleet_adj={"": ["BOE", "AEG"]},
            ),
            "BOE": ProvinceNodeDef(
                id="BOE",
                name="Boeotia",
                type=ProvinceType.COAST,
                is_supply_center=True,
                home_power=None,
                army_adj=["ATH", "COR"],
                fleet_adj={"": ["ATH", "COR", "AEG"]},
            ),
            "COR": ProvinceNodeDef(
                id="COR",
                name="Corinth",
                type=ProvinceType.COAST,
                is_supply_center=True,
                home_power="SPARTA",
                army_adj=["BOE"],
                fleet_adj={"": ["BOE", "AEG"]},
            ),
            "AEG": ProvinceNodeDef(
                id="AEG",
                name="Aegean Sea",
                type=ProvinceType.SEA,
                is_supply_center=False,
                home_power=None,
                army_adj=[],
                fleet_adj={"": ["ATH", "BOE", "COR"]},
            ),
            "OLY": ProvinceNodeDef(
                id="OLY",
                name="Olympus",
                type=ProvinceType.IMPASSABLE,
                is_supply_center=False,
                home_power=None,
                army_adj=[],
                fleet_adj={},
            ),
        },
        starting_units=[
            StartingUnitDef(
                id="ATH_A_ATH", power="ATHENS", unit_type=UnitType.ARMY, province="ATH"
            ),
            StartingUnitDef(
                id="SPA_F_COR", power="SPARTA", unit_type=UnitType.FLEET, province="COR"
            ),
        ],
    )
    geometry = GeometryLayer(
        provinces={
            pid: ProvinceBorderGeometry(path="M0,0 L40,0 L40,40 Z") for pid in nodes.provinces
        },
        impassable_shapes=[],
    )
    typ = NameTypographyDef(font_style="normal", font_weight=700, uppercase=False, halo=True)
    style = StyleLayer(
        theme=MapThemeDef(),
        typography={t: typ for t in ProvinceType},
        powers={
            "ATHENS": PowerStyleDef(color="#2563eb"),
            "SPARTA": PowerStyleDef(color="#dc2626"),
        },
        provinces={
            pid: ProvinceStyleDef(
                unit=(20, 20),
                star=(12, 12) if p.is_supply_center else None,
            )
            for pid, p in nodes.provinces.items()
        },
    )
    return manifest, nodes, geometry, style


def test_valid_custom_pack_passes():
    manifest, nodes, geometry, style = _valid_pack()
    report = validate_map_pack(manifest, nodes, geometry, style)
    assert report.valid is True
    assert report.errors == []
    assert report.stats.province_count == 5
    assert report.stats.sc_count == 3
    assert report.stats.impassable_count == 1


def test_asymmetric_edge_and_missing_geometry_fail():
    manifest, nodes, geometry, style = _valid_pack()
    nodes.provinces["ATH"].army_adj = []  # BOE still points to ATH
    del geometry.provinces["OLY"]

    report = validate_map_pack(manifest, nodes, geometry, style)
    assert report.valid is False
    codes = {e.code for e in report.errors}
    assert "ASYMMETRIC_ARMY_EDGE" in codes
    assert "MISSING_GEOMETRY" in codes


def test_victory_exceeding_scs_and_illegal_unit_terrain_fail():
    manifest, nodes, geometry, style = _valid_pack()
    manifest.victory_centers = 10
    nodes.starting_units[0].province = "AEG"  # Army on SEA

    report = validate_map_pack(manifest, nodes, geometry, style)
    assert report.valid is False
    codes = {e.code for e in report.errors}
    assert "VICTORY_EXCEEDS_SCS" in codes
    assert "ARMY_ON_SEA" in codes


@pytest.mark.parametrize("season", ["", "spring", "Winter"])
def test_a_game_starts_in_spring_or_fall(season):
    manifest, nodes, geometry, style = _valid_pack()
    manifest.start_season = season

    report = validate_map_pack(manifest, nodes, geometry, style)
    assert [e.code for e in report.errors] == ["INVALID_START_SEASON"]


def test_disconnected_province_emits_warning_only():
    manifest, nodes, geometry, style = _valid_pack()
    nodes.provinces["ISL"] = ProvinceNodeDef(
        id="ISL",
        name="Isolated Isle",
        type=ProvinceType.LAND,
        is_supply_center=False,
    )
    geometry.provinces["ISL"] = ProvinceBorderGeometry(path="M100,100 L120,100 L120,120 Z")
    style.provinces["ISL"] = ProvinceStyleDef(unit=(110, 110))

    report = validate_map_pack(manifest, nodes, geometry, style)
    assert report.valid is True
    assert any(
        w.code == "DISCONNECTED_PROVINCE" and w.province_id == "ISL" for w in report.warnings
    )


def test_unsafe_coast_tag_svg_is_rejected():
    manifest, nodes, geometry, style = _valid_pack()
    style.coast_tags = [CoastTagDef(id="bad", text="NC", svg="<script>alert(1)</script>")]
    report = validate_map_pack(manifest, nodes, geometry, style)
    assert report.valid is False
    assert any(e.code == "INVALID_COAST_TAG_SVG" for e in report.errors)


def test_order_words_and_short_power_ids_are_ordinary_names():
    manifest, nodes, geometry, style = _valid_pack()
    nodes.provinces["VIA"] = ProvinceNodeDef(
        id="VIA", name="Hold", type=ProvinceType.LAND, army_adj=["BOE"]
    )
    nodes.provinces["BOE"].army_adj.append("VIA")
    geometry.provinces["VIA"] = ProvinceBorderGeometry(path="M120,120 L140,120 L140,140 Z")
    style.provinces["VIA"] = ProvinceStyleDef(unit=(130, 130))
    nodes.powers.append(
        PowerIdentity(id="USA", name="United States", short_name="USA", adjective="American")
    )
    style.powers["USA"] = PowerStyleDef(color="#111111")
    report = validate_map_pack(manifest, nodes, geometry, style)
    assert report.errors == []


def test_names_that_mean_two_things_are_rejected():
    manifest, nodes, geometry, style = _valid_pack()
    nodes.provinces["COR"].name = " attica"  # The name of ATH.
    nodes.provinces["OLY"].name = "Sparta"
    nodes.powers[0].adjective = "Boeotia"
    report = validate_map_pack(manifest, nodes, geometry, style)
    assert report.valid is False
    duplicates = [e for e in report.errors if e.code == "DUPLICATE_DATC_ALIAS"]
    assert [(e.province_id, e.power_id) for e in duplicates] == [
        ("COR", None),
        (None, "ATHENS"),
        (None, "SPARTA"),
    ]


def test_problems_only_the_rules_engine_sees_are_errors(monkeypatch):
    problem = MapProblem("SOME_PROBLEM", "The engine minds this.", province="ATH")
    monkeypatch.setattr(map_validator, "validate_map", lambda nodes: [problem])
    report = validate_map_pack(*_valid_pack())
    assert report.valid is False
    assert [(e.code, e.message, e.province_id) for e in report.errors] == [
        ("SOME_PROBLEM", "The engine minds this.", "ATH")
    ]


def test_a_map_the_rules_engine_cannot_play_is_an_error(monkeypatch):
    def fail(nodes):
        raise GodipError("it gave up")

    monkeypatch.setattr(map_validator, "validate_map", fail)
    report = validate_map_pack(*_valid_pack())
    assert report.valid is False
    assert [e.code for e in report.errors] == ["MAP_COMPILE_FAILED"]
    assert "it gave up" in report.errors[0].message


def test_a_missing_rules_engine_is_not_the_maps_fault(monkeypatch):
    def fail(nodes):
        raise GodipUnavailableError("nothing to run")

    monkeypatch.setattr(map_validator, "validate_map", fail)
    with pytest.raises(GodipUnavailableError):
        validate_map_pack(*_valid_pack())


def test_live_svg_filter_fails_validation():
    manifest, nodes, geometry, style = _valid_pack()
    report = validate_map_pack(
        manifest,
        nodes,
        geometry,
        style,
        art_svgs={
            "foreground": '<svg><defs><filter id="blur"><feGaussianBlur/></filter></defs></svg>'
        },
    )
    assert report.valid is False
    assert any(e.code == "LIVE_SVG_FILTER" for e in report.errors)


def test_svg_background_overlay_and_large_foreground_emit_perf_warnings():
    manifest, nodes, geometry, style = _valid_pack()
    manifest.layers.art = MapArtLayers(
        background=ArtLayerRef(kind="svg", asset="art/background.svg"),
        overlay=ArtLayerRef(kind="image", asset="art/grain.webp"),
        foreground=ArtLayerRef(kind="svg", asset="art/foreground.svg"),
    )
    heavy_d = "M0,0 " + "L1,1 " * 18_005
    report = validate_map_pack(
        manifest,
        nodes,
        geometry,
        style,
        art_svgs={"foreground": f'<svg><path d="{heavy_d}"/></svg>'},
    )
    assert report.valid is True
    codes = {w.code for w in report.warnings}
    assert {"SVG_BACKGROUND_ART", "OVERLAY_ART_PERF", "LARGE_FOREGROUND_SVG"} <= codes


def test_duplicate_starting_unit_id_fails_validation():
    manifest, nodes, geometry, style = _valid_pack()
    nodes.starting_units[1] = StartingUnitDef(
        id=nodes.starting_units[0].id,
        power="SPARTA",
        unit_type=UnitType.FLEET,
        province="COR",
    )
    report = validate_map_pack(manifest, nodes, geometry, style)
    assert report.valid is False
    assert any(e.code == "DUPLICATE_UNIT_ID" for e in report.errors)


def test_zero_starting_units_and_no_movement_edges_fail():
    manifest, nodes, geometry, style = _valid_pack()
    nodes.starting_units = []
    for prov in nodes.provinces.values():
        prov.army_adj = []
        prov.fleet_adj = {}
    report = validate_map_pack(manifest, nodes, geometry, style)
    assert report.valid is False
    codes = {e.code for e in report.errors}
    assert "NO_STARTING_UNITS" in codes
    assert "NO_MOVEMENT_EDGES" in codes
    warn_codes = {w.code for w in report.warnings}
    assert "POWER_WITHOUT_UNITS" in warn_codes
