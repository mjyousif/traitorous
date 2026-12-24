"""Map looks (`MapSkinDef`): manifest checks and laying a look's style patch over a pack."""

import json
import math

import pytest
from domain.map_pack import ART_SLOTS, MapManifest, MapSkinStylePatch, StyleLayer
from domain.map_skins import apply_skin_style, check_skins, find_skin
from domain.studio import StudioMapBundle
from pydantic import ValidationError
from storage.map_store import DEFAULT_MAP_ID, LocalFileMapStore, _default_maps_dir

REPO_ROOT = _default_maps_dir().parent
# Looks whose background is painted in Python rather than baked from an SVG: the script is
# the source the art is rebuilt from.
PAINTED_LOOKS = {
    "pearl": "scripts/map_look_pearl.py",
    "table": "scripts/build_map_table.py",
    "table-light": "scripts/build_map_table.py",
}


@pytest.fixture(scope="module")
def europe() -> tuple[MapManifest, StyleLayer]:
    store = LocalFileMapStore()
    manifest = store.get_manifest(DEFAULT_MAP_ID)
    style = StyleLayer.model_validate_json(store.get_style_bytes(DEFAULT_MAP_ID))
    return manifest, style


def _manifest(**extra) -> MapManifest:
    return MapManifest.model_validate(
        {
            "id": "mini",
            "name": "Mini",
            "viewBox": {"width": 10, "height": 10},
            "layers": {"nodes": "n.json", "geometry": "g.json", "style": "s.json"},
            **extra,
        }
    )


def test_europe_draws_the_map_table_for_1901_pearl_for_aero_and_classic_otherwise(europe):
    manifest, style = europe
    ids = [skin.id for skin in manifest.skins]
    assert ids == ["classic", "table", "table-light", "lamplit", "pearl"]
    assert manifest.default_skin == "classic"
    assert find_skin(manifest, "1901").id == "table"
    assert find_skin(manifest, "1901", "table-light").id == "table-light"
    assert find_skin(manifest, "1901", "lamplit").id == "lamplit"
    assert find_skin(manifest, "aero").id == "pearl"
    assert find_skin(manifest, "default").id == "classic"
    check_skins(manifest, style)


def test_europe_look_art_is_in_the_pack():
    store = LocalFileMapStore()
    maps_root = _default_maps_dir()
    for map_id in (DEFAULT_MAP_ID, "ancient_greece"):
        manifest = store.get_manifest(map_id)
        pack = maps_root / map_id
        assert manifest.layers.art.background is not None
        assert manifest.layers.art.background.kind == "image"
        assert (pack / manifest.layers.art.background.asset).is_file()
        assert (pack / "art" / "background.svg").is_file()
        assert manifest.layers.art.overlay is None
        assert manifest.layers.art.foreground is not None
        assert manifest.layers.art.foreground.kind == "svg"
        assert (pack / manifest.layers.art.foreground.asset).is_file()
        for skin in manifest.skins:
            for slot in ART_SLOTS:
                ref = getattr(skin.art, slot)
                if ref is not None:
                    assert (pack / ref.asset).is_file(), f"{skin.id} {slot}: {ref.asset}"
            assert skin.art.overlay is None
            if skin.art.background is not None:
                assert skin.art.background.kind == "image"
                source = (pack / skin.art.background.asset).with_suffix(".svg")
                if skin.id in PAINTED_LOOKS:
                    source = REPO_ROOT / PAINTED_LOOKS[skin.id]
                assert source.is_file(), f"{skin.id} background source: {source}"
            if skin.art.foreground is not None:
                assert skin.art.foreground.kind == "svg"


def test_every_close_up_square_a_look_promises_is_in_the_pack():
    """The browser works out the squares' names from the board's size, so none may be missing."""
    maps_root = _default_maps_dir()
    manifest = LocalFileMapStore().get_manifest(DEFAULT_MAP_ID)
    checked = 0
    for skin in manifest.skins:
        light = skin.art.light if skin.art else None
        if light is None or light.tile_size is None:
            continue
        folder = (maps_root / DEFAULT_MAP_ID / light.asset).with_suffix("")
        columns = math.ceil(manifest.view_box.width / light.tile_size)
        rows = math.ceil(manifest.view_box.height / light.tile_size)
        wanted = {f"{column}-{row}.webp" for column in range(columns) for row in range(rows)}
        assert {path.name for path in folder.iterdir()} == wanted, skin.id
        checked += 1
    assert checked == 2


def test_what_a_painted_look_needs_reaches_the_browser(europe):
    """The manifest is served from the model, so a field the model lacks would be dropped."""
    served = europe[0].model_dump(by_alias=True, mode="json")
    for look in (skin for skin in served["skins"] if skin["id"].startswith("table")):
        assert look["art"]["light"]["tileSize"] == 256
        for season in ("Spring", "Fall", "Winter"):
            snow = look["art"][f"snow{season}"]["asset"]
            assert snow.endswith(f"snow-{season.lower()}.webp")
        assert look["art"]["borders"]["asset"].endswith("borders.svg")
        assert look["style"]["theme"]["landPaint"]["snowInk"]


def test_europe_looks_never_change_a_flag(europe):
    """A look may recolour a power's land and pieces, but its flag is the same in every look."""
    manifest, style = europe
    for skin in manifest.skins:
        merged = apply_skin_style(style, skin.style)
        for power, base in style.powers.items():
            assert merged.powers[power].flag == base.flag


def test_a_europe_look_that_recolours_a_piece_recolours_its_accents(europe):
    """Borders, tints and panel accents follow the piece, or they would show the old colour."""
    manifest, _ = europe
    for skin in manifest.skins:
        for power, patch in skin.style.powers.items() if skin.style else ():
            if "color" in patch:
                missing = {"borderColor", "lightBg", "uiColor", "arrowColor"} - patch.keys()
                assert not missing, f"{skin.id} {power}: {missing}"


def test_patch_overrides_only_the_keys_it_names(europe):
    _, style = europe
    patch = MapSkinStylePatch.model_validate(
        {
            "theme": {"seaFill": "#a7b7b9", "borderWidth": 0.8},
            "typography": {"SEA": {"uppercase": False}},
            "powers": {"FRANCE": {"fillColor": "#2f5a94"}},
        }
    )
    merged = apply_skin_style(style, patch)
    assert merged.theme.sea_fill == "#a7b7b9"
    assert merged.theme.border_width == 0.8
    assert merged.theme.parchment == style.theme.parchment
    assert merged.typography["SEA"].uppercase is False
    assert merged.typography["SEA"].font_style == style.typography["SEA"].font_style
    assert merged.powers["FRANCE"].fill_color == "#2f5a94"
    assert merged.powers["FRANCE"].color == style.powers["FRANCE"].color
    assert merged.powers["ENGLAND"] == style.powers["ENGLAND"]
    # Placements never change with the look
    assert merged.provinces == style.provinces
    assert merged.coast_tags == style.coast_tags


@pytest.mark.parametrize(
    "patch, message",
    [
        ({"theme": {"seaFil": "#fff"}}, "unknown theme keys: seaFil"),
        ({"powers": {"FRANCE": {"fill": "#fff"}}}, "unknown powers.FRANCE keys: fill"),
        ({"powers": {"ATHENS": {"color": "#fff"}}}, "not one of the map's powers"),
        ({"typography": {"LAND": {"fontWeight": "heavy"}}}, "fontWeight"),
    ],
)
def test_patch_rejects_what_the_style_layer_does_not_have(europe, patch, message):
    _, style = europe
    with pytest.raises(ValueError, match=message):
        apply_skin_style(style, MapSkinStylePatch.model_validate(patch))


def test_check_skins_names_the_broken_look(europe):
    _, style = europe
    manifest = _manifest(
        skins=[
            {"id": "ok", "name": "OK"},
            {"id": "bad", "name": "Bad", "style": {"theme": {"nope": 1}}},
        ]
    )
    with pytest.raises(ValueError, match="Map look 'bad'"):
        check_skins(manifest, style)


@pytest.mark.parametrize(
    "extra, message",
    [
        ({"skins": [{"id": "a", "name": "A"}, {"id": "a", "name": "B"}]}, "unique"),
        ({"skins": [{"id": "a", "name": "A"}], "defaultSkin": "b"}, "not one of the map's looks"),
        ({"skins": [{"id": "Survey", "name": "Survey"}]}, "Invalid map look id"),
        ({"skins": [{"id": "a", "name": ""}]}, "at least 1 character"),
        ({"skins": [{"id": f"s{i}", "name": "S"} for i in range(9)]}, "at most 8 looks"),
        ({"skins": [{"id": "a", "name": "A", "themes": ["Not A Theme"]}]}, "invalid theme"),
    ],
)
def test_manifest_rejects_bad_looks(extra, message):
    with pytest.raises(ValidationError, match=message):
        _manifest(**extra)


def test_find_skin_picks_the_themes_look_then_the_default_then_none():
    with_default = _manifest(
        skins=[{"id": "a", "name": "A", "themes": ["1901"]}, {"id": "b", "name": "B"}],
        defaultSkin="b",
    )
    assert find_skin(with_default, "1901").id == "a"
    assert find_skin(with_default, "aero").id == "b"
    assert find_skin(with_default, None).id == "b"
    assert find_skin(_manifest(skins=[{"id": "a", "name": "A"}]), "default") is None
    assert find_skin(_manifest(), None) is None


def test_find_skin_draws_the_players_pick_when_the_theme_has_it():
    manifest = _manifest(
        skins=[
            {"id": "a", "name": "A", "themes": ["1901"]},
            {"id": "b", "name": "B", "themes": ["1901", "aero"]},
        ]
    )
    assert find_skin(manifest, "1901").id == "a"
    assert find_skin(manifest, "1901", "b").id == "b"
    assert find_skin(manifest, "1901", "gone").id == "a"
    assert find_skin(manifest, "aero", "a").id == "b"


def test_studio_bundles_carry_no_looks(europe):
    manifest, style = europe
    store = LocalFileMapStore()
    bundle = StudioMapBundle(
        manifest=manifest,
        nodes=store.get_nodes(DEFAULT_MAP_ID),
        geometry=json.loads(store.get_geometry_bytes(DEFAULT_MAP_ID)),
        style=style,
    )
    assert bundle.manifest.skins == []
    assert bundle.manifest.default_skin is None
    # The store's cached manifest is not changed by that
    assert store.get_manifest(DEFAULT_MAP_ID).skins
