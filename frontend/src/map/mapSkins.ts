import type {
  MapArtLayers,
  MapManifest,
  MapSkin,
  StyleLayer,
} from '../types/mapPack';

/** The looks a theme can draw a map in, the theme's own first. */
export function skinsForTheme(
  manifest: MapManifest,
  theme: string | null | undefined,
): MapSkin[] {
  if (!theme) return [];
  return (manifest.skins ?? []).filter((skin) => skin.themes?.includes(theme));
}

/**
 * The look a map is drawn in for an interface theme: the player's pick (`look`) when the theme
 * has it, else the theme's first look, else the map's default look, else null (the pack's own art
 * and style). The backend's `find_skin` agrees.
 */
export function resolveSkin(
  manifest: MapManifest,
  theme: string | null | undefined,
  look?: string | null,
): MapSkin | null {
  const forTheme = skinsForTheme(manifest, theme);
  return (
    forTheme.find((skin) => skin.id === look) ??
    forTheme[0] ??
    manifest.skins?.find((skin) => skin.id === manifest.defaultSkin) ??
    null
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
    light: skin.art.light ?? base.light,
    borders: skin.art.borders ?? base.borders,
    snowSpring: skin.art.snowSpring ?? base.snowSpring,
    snowFall: skin.art.snowFall ?? base.snowFall,
    snowWinter: skin.art.snowWinter ?? base.snowWinter,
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
