"""Applying a map look (`MapSkinDef`) to a pack's style layer.

The frontend does the same merge when it loads a look (`frontend/src/map/mapSkins.ts`); this
copy is what checks a pack's looks before they are served.
"""

from typing import Any

from domain.map_pack import (
    MapManifest,
    MapSkinDef,
    MapSkinStylePatch,
    MapThemeDef,
    NameTypographyDef,
    PowerStyleDef,
    StyleLayer,
)
from pydantic import BaseModel


def _allowed_keys(model: type[BaseModel]) -> set[str]:
    return {field.alias or name for name, field in model.model_fields.items()}


_THEME_KEYS = _allowed_keys(MapThemeDef)
_TYPOGRAPHY_KEYS = _allowed_keys(NameTypographyDef)
_POWER_KEYS = _allowed_keys(PowerStyleDef)


def _check_keys(where: str, patch: dict[str, Any], allowed: set[str]) -> None:
    unknown = sorted(set(patch) - allowed)
    if unknown:
        raise ValueError(f"Map look sets unknown {where} keys: {', '.join(unknown)}.")


def apply_skin_style(style: StyleLayer, patch: MapSkinStylePatch) -> StyleLayer:
    """Return `style` with the look's theme, typography and power values laid over it.

    Raises `ValueError` for a key the style layer does not have, a power or name type the
    pack does not define, or a value the style layer would reject.
    """
    merged = style.model_dump(by_alias=True)

    _check_keys("theme", patch.theme, _THEME_KEYS)
    merged["theme"] = {**merged["theme"], **patch.theme}

    for kind, values in patch.typography.items():
        _check_keys(f"typography.{kind}", values, _TYPOGRAPHY_KEYS)
        if kind not in merged["typography"]:
            raise ValueError(f"Map look styles '{kind}' names, which the map does not style.")
        merged["typography"][kind] = {**merged["typography"][kind], **values}

    for power, values in patch.powers.items():
        _check_keys(f"powers.{power}", values, _POWER_KEYS)
        if power not in merged["powers"]:
            raise ValueError(f"Map look recolours '{power}', which is not one of the map's powers.")
        merged["powers"][power] = {**merged["powers"][power], **values}

    return StyleLayer.model_validate(merged)


def find_skin(manifest: MapManifest, theme: str | None) -> MapSkinDef | None:
    """The look that names `theme`, else the map's default look, else None (the pack's own art).

    The frontend's `resolveSkin` (`frontend/src/map/mapSkins.ts`) picks the same way.
    """
    for skin in manifest.skins:
        if theme and theme in skin.themes:
            return skin
    if manifest.default_skin:
        return next(skin for skin in manifest.skins if skin.id == manifest.default_skin)
    return None


def check_skins(manifest: MapManifest, style: StyleLayer) -> None:
    """Raise `ValueError` if any of the map's looks cannot be applied to its style layer."""
    for skin in manifest.skins:
        try:
            apply_skin_style(style, skin.style)
        except ValueError as ex:
            raise ValueError(f"Map look '{skin.id}': {ex}") from ex
