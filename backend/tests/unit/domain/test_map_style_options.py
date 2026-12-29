"""Renderer options a map pack's style can set: overlay art, hatching, name fonts, arrow style, territory wash."""

import pytest
from api.maps import _resolve_manifest_urls
from domain.map_look import (
    ArrowStyleDef,
    MapThemeDef,
    NameTypographyDef,
    TerritoryWashDef,
    ToneDef,
)
from domain.map_pack import HatchPatternDef, MapManifest, PowerStyleDef
from pydantic import ValidationError

_TYPOGRAPHY = {"fontStyle": "normal", "fontWeight": 400, "uppercase": True, "halo": False}
_POWER = {"color": "#111111"}


def test_options_default_to_the_standard_look():
    assert MapThemeDef().arrows is None
    assert MapThemeDef().territory_wash is None
    assert NameTypographyDef.model_validate(_TYPOGRAPHY).font_family is None
    assert MapThemeDef().country_tones is None
    assert PowerStyleDef.model_validate(_POWER).pattern is None


def test_arrow_style_reads_camel_case_and_fills_defaults():
    theme = MapThemeDef.model_validate(
        {"arrows": {"wobble": 1.2, "widthScale": 1.5, "halo": False, "supportDasharray": "1 1.8"}}
    )
    assert theme.arrows == ArrowStyleDef(
        wobble=1.2, width_scale=1.5, halo=False, support_dasharray="1 1.8"
    )
    assert theme.arrows.opacity == 1.0


@pytest.mark.parametrize(
    "arrows",
    [{"wobble": 7}, {"widthScale": 0}, {"opacity": 0}, {"supportDasharray": "url(#x)"}],
)
def test_arrow_style_rejects_out_of_range_values(arrows):
    with pytest.raises(ValidationError):
        MapThemeDef.model_validate({"arrows": arrows})


def test_hatch_pattern_defaults_and_limits():
    power = PowerStyleDef.model_validate({**_POWER, "pattern": {"angle": 30}})
    assert power.pattern == HatchPatternDef(angle=30)
    assert power.pattern.color is None  # the power's own colour
    with pytest.raises(ValidationError):
        PowerStyleDef.model_validate({**_POWER, "pattern": {"spacing": 0}})
    with pytest.raises(ValidationError):
        PowerStyleDef.model_validate({**_POWER, "pattern": {"kind": "dots"}})


def test_territory_wash_defaults_and_limits():
    assert MapThemeDef.model_validate({"territoryWash": {}}).territory_wash == TerritoryWashDef(
        width=14, opacity=0.8
    )
    for bad in [{"width": 0}, {"width": 65}, {"opacity": 0}, {"opacity": 1.1}]:
        with pytest.raises(ValidationError):
            MapThemeDef.model_validate({"territoryWash": bad})


def test_country_tones_take_some_or_all_of_the_three():
    land = {"lightness": 0.35, "keep": 0.18, "chroma": 0.74}
    tones = MapThemeDef.model_validate({"countryTones": {"land": land}}).country_tones
    assert tones.land == ToneDef(**land)
    assert tones.edge is None and tones.arrow is None
    for bad in [{"lightness": 1.1}, {"keep": -0.1}, {"chroma": 4}]:
        with pytest.raises(ValidationError):
            MapThemeDef.model_validate({"countryTones": {"land": {**land, **bad}}})


def test_a_pack_saved_with_the_old_colours_still_loads():
    """Maps saved before a country had one colour carry several; only `color` is read."""
    old = {**_POWER, "fillColor": "#222222", "borderColor": "#333333", "lightBg": "#444444"}
    assert PowerStyleDef.model_validate(old) == PowerStyleDef.model_validate(_POWER)


def test_name_font_takes_a_font_family_list_only():
    typography = NameTypographyDef.model_validate(
        {**_TYPOGRAPHY, "fontFamily": "'Courier Prime', \"Courier New\", monospace"}
    )
    assert typography.font_family == "'Courier Prime', \"Courier New\", monospace"
    for bad in ["serif; color: red", "x}", "<script>"]:
        with pytest.raises(ValidationError):
            NameTypographyDef.model_validate({**_TYPOGRAPHY, "fontFamily": bad})


def test_overlay_art_is_served_from_the_map_art_route():
    manifest = MapManifest.model_validate(
        {
            "schemaVersion": 1,
            "id": "demo",
            "name": "Demo",
            "viewBox": {"x": 0, "y": 0, "width": 10, "height": 10},
            "victoryCenters": 3,
            "startSeason": "Spring",
            "startYear": 1901,
            "layers": {
                "nodes": "nodes.json",
                "geometry": "geometry.json",
                "style": "style.json",
                "art": {
                    "overlay": {"kind": "image", "asset": "art/grain.webp", "blendMode": "multiply"}
                },
            },
        }
    )
    overlay = _resolve_manifest_urls(manifest).layers.art.overlay
    assert overlay.asset == "/api/maps/demo/art/grain.webp"
    assert overlay.blend_mode == "multiply"
