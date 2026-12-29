import type {
  MapArtLayers,
  MapManifest,
  MapSkin,
  StyleLayer,
} from '../types/mapPack';

/**
 * The look a map is drawn in: the player's pick (`look`) when the map has it, else the map's
 * default look, else its first. Null for a map without looks: its own art and style.
 */
export function resolveSkin(
  manifest: MapManifest,
  look?: string | null,
): MapSkin | null {
  const skins = manifest.skins ?? [];
  const named = (id?: string | null) => skins.find((skin) => skin.id === id);
  return named(look) ?? named(manifest.defaultSkin) ?? skins[0] ?? null;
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
 * The pack's style with the look's theme and typography laid over it. The backend checks every
 * key when it serves the manifest (`domain/map_skins.py`), so this only merges. A name type the
 * pack does not have is skipped.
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
  return {
    ...style,
    theme: { ...style.theme, ...patch.theme },
    typography,
  };
}
