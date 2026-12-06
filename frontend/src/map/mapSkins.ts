import type {
  MapArtLayers,
  MapManifest,
  MapSkin,
  StyleLayer,
} from '../types/mapPack';

/**
 * The look a map is drawn in for an interface theme: the look that names the theme, else the
 * map's default look, else null (the pack's own art and style). The backend's `find_skin`
 * agrees.
 */
export function resolveSkin(
  manifest: MapManifest,
  theme: string | null | undefined,
): MapSkin | null {
  const skins = manifest.skins ?? [];
  const forTheme = theme
    ? skins.find((skin) => skin.themes?.includes(theme))
    : undefined;
  return (
    forTheme ?? skins.find((skin) => skin.id === manifest.defaultSkin) ?? null
  );
}

/** The pack's art with each slot the look sets replaced; a slot it leaves out keeps the pack's. */
export function applySkinArt(
  base: MapArtLayers,
  skin: MapSkin | null,
): MapArtLayers {
  if (!skin?.art) return base;
  return {
    defs: skin.art.defs ?? base.defs,
    background: skin.art.background ?? base.background,
    overlay: skin.art.overlay ?? base.overlay,
    foreground: skin.art.foreground ?? base.foreground,
  };
}

/**
 * The pack's style with the look's theme, typography and power values laid over it. The
 * backend checks every key when it serves the manifest (`domain/map_skins.py`), so this only
 * merges. A power or name type the pack does not have is skipped.
 */
export function applySkinStyle(
  style: StyleLayer,
  skin: MapSkin | null,
): StyleLayer {
  const patch = skin?.style;
  if (!patch) return style;

  const typography = { ...style.typography };
  for (const [kind, values] of Object.entries(patch.typography ?? {})) {
    const key = kind as keyof typeof typography;
    if (typography[key]) typography[key] = { ...typography[key], ...values };
  }
  const powers = { ...style.powers };
  for (const [power, values] of Object.entries(patch.powers ?? {})) {
    const key = power as keyof typeof powers;
    if (powers[key]) powers[key] = { ...powers[key], ...values };
  }
  return {
    ...style,
    theme: { ...style.theme, ...patch.theme },
    typography,
    powers,
  };
}
