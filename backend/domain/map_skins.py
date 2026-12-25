"""Applying a map look (`MapSkinDef`) to a pack's style layer.

The frontend does the same merge when it loads a look (`frontend/src/map/mapSkins.ts`); this
copy is what checks a pack's looks before they are served.
"""

from typing import Any

from domain.map_look import MapThemeDef, NameTypographyDef
from domain.map_pack import MapManifest, MapSkinDef, MapSkinStylePatch, StyleLayer
from pydantic import BaseModel


def _allowed_keys(model: type[BaseModel]) -> set[str]:
    return {field.alias or name for name, field in model.model_fields.items()}


_THEME_KEYS = _allowed_keys(MapThemeDef)
_TYPOGRAPHY_KEYS = _allowed_keys(NameTypographyDef)


def _check_keys(where: str, patch: dict[str, Any], allowed: set[str]) -> None:
    unknown = sorted(set(patch) - allowed)
    if unknown:
        raise ValueError(f"Map look sets unknown {where} keys: {', '.join(unknown)}.")


def apply_skin_style(style: StyleLayer, patch: MapSkinStylePatch) -> StyleLayer:
    """Return `style` with the look's theme and typography laid over it.

    Raises `ValueError` for a key the style layer does not have, a name type the pack does not
    define, or a value the style layer would reject.
    """
    merged = style.model_dump(by_alias=True)

    _check_keys("theme", patch.theme, _THEME_KEYS)
    merged["theme"] = {**merged["theme"], **patch.theme}

    for kind, values in patch.typography.items():
        _check_keys(f"typography.{kind}", values, _TYPOGRAPHY_KEYS)
        if kind not in merged["typography"]:
            raise ValueError(f"Map look styles '{kind}' names, which the map does not style.")
        merged["typography"][kind] = {**merged["typography"][kind], **values}

    return StyleLayer.model_validate(merged)


def find_skin(
    manifest: MapManifest, theme: str | None, look: str | None = None
) -> MapSkinDef | None:
    """The look a map is drawn in: the player's pick (`look`) when the map has it, else the first
    look that names their theme, else the map's default look, else None (its own art).

    The frontend's `resolveSkin` (`frontend/src/map/mapSkins.ts`) picks the same way.
    """
    by_id = {skin.id: skin for skin in manifest.skins}
    for_theme = (skin for skin in manifest.skins if theme and theme in skin.themes)
    return by_id.get(look or "") or next(for_theme, None) or by_id.get(manifest.default_skin or "")


def check_skins(manifest: MapManifest, style: StyleLayer) -> None:
    """Raise `ValueError` if any of the map's looks cannot be applied to its style layer."""
    for skin in manifest.skins:
        try:
            apply_skin_style(style, skin.style)
        except ValueError as ex:
            raise ValueError(f"Map look '{skin.id}': {ex}") from ex
