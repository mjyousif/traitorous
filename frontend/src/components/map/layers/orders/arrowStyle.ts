import { getPowerMeta, useMapPack } from '../../../../map/mapPackStore';
import type { Power } from '../../../../types/diplomacy';
import { wobblePath } from '../../utils/handDrawn';

/** How the map's look draws order arrows (`theme.arrows`), with the standard arrows as defaults. */
export interface ResolvedArrowStyle {
  widthScale: number;
  halo: boolean;
  opacity: number;
  /** Dash pattern for supports and convoys, or null for each layer's own. */
  supportDasharray: string | null;
  /** The colour of a power's move arrows. */
  colorFor: (power: Power) => string;
  /** The path redrawn hand-drawn, seeded so the same order always looks the same. */
  wobble: (d: string, seed: string) => string;
}

export function useArrowStyle(): ResolvedArrowStyle {
  const { style, powerStyles } = useMapPack();
  const arrows = style.theme.arrows ?? {};
  const amplitude = arrows.wobble ?? 0;
  return {
    widthScale: arrows.widthScale ?? 1,
    halo: arrows.halo ?? true,
    opacity: arrows.opacity ?? 1,
    supportDasharray: arrows.supportDasharray ?? null,
    colorFor: (power) =>
      powerStyles[power]?.arrowColor ?? getPowerMeta(power).color,
    wobble: (d, seed) => wobblePath(d, amplitude, seed),
  };
}

/** How opaque a past turn's failed order is unless it is focused, so what happened stands out. */
export const FAILED_OPACITY = 0.45;
