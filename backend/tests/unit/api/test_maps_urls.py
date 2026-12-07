"""`_resolve_manifest_urls` turns a pack's relative layer and art paths into `/api/maps/*` URLs."""

from api.maps import _resolve_manifest_urls
from domain.map_pack import MapManifest


def test_look_art_is_served_from_the_maps_art_route():
    manifest = MapManifest.model_validate(
        {
            "id": "mini",
            "name": "Mini",
            "viewBox": {"width": 10, "height": 10},
            "layers": {
                "nodes": "nodes.json",
                "geometry": "geometry.json",
                "style": "style.json",
                "art": {"background": {"kind": "svg", "asset": "art/background.svg"}},
            },
            "skins": [
                {"id": "classic", "name": "Classic"},
                {
                    "id": "survey",
                    "name": "Survey",
                    "art": {
                        "background": {"kind": "svg", "asset": "art/skins/survey/background.svg"},
                        "foreground": {"kind": "image", "asset": "https://cdn.example/fg.webp"},
                        "overlay": {"kind": "image", "asset": "art/skins/survey/grain.webp"},
                    },
                },
            ],
            "defaultSkin": "survey",
        }
    )
    resolved = _resolve_manifest_urls(manifest).model_dump(by_alias=True)
    classic, survey = resolved["skins"]
    assert classic["art"] == {"defs": None, "background": None, "overlay": None, "foreground": None}
    assert survey["art"]["background"]["asset"] == "/api/maps/mini/art/skins/survey/background.svg"
    assert survey["art"]["foreground"]["asset"] == "https://cdn.example/fg.webp"
    assert survey["art"]["overlay"]["asset"] == "/api/maps/mini/art/skins/survey/grain.webp"
    assert resolved["defaultSkin"] == "survey"
    assert resolved["layers"]["art"]["background"]["asset"] == "/api/maps/mini/art/background.svg"


def test_resolve_manifest_urls_includes_versioned_flags():
    from domain.map_pack import ArtLayerRef

    manifest = MapManifest.model_validate(
        {
            "id": "mini",
            "name": "Mini",
            "viewBox": {"width": 10, "height": 10},
            "layers": {
                "nodes": "nodes.json",
                "geometry": "geometry.json",
                "style": "style.json",
            },
        }
    )
    style_flags = {
        "FRANCE": ArtLayerRef(kind="svg", asset="art/flags/france.svg"),
    }
    resolved = _resolve_manifest_urls(manifest, version="v1", style_flags=style_flags).model_dump(
        by_alias=True
    )
    assert (
        resolved["layers"]["flags"]["FRANCE"]["asset"]
        == "/api/maps/mini/art/flags/france.svg?v=v1"
    )
