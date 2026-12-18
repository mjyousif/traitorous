import { createContext, useContext } from 'react';
import type { Point } from '../../types/mapPack';
import type { UnitZoomScale } from '../../utils/displayPrefs';

/** The player's unit size as a multiple of each piece style's own, for everything on the map. */
export const PieceScaleContext = createContext(1);

export const usePieceScale = (): number => useContext(PieceScaleContext);

/** The current zoom-driven multiplier (`1` in map mode, `1/zoom` in screen mode). */
export const ZoomScaleContext = createContext(1);

export const useZoomScale = (): number => useContext(ZoomScaleContext);

/**
 * Multiplier applied to a piece in board units for the current camera zoom and scaling mode:
 * - `'map'`: constant size on the map (`1`).
 * - `'damped'`: constant on the map when zoomed out (`<= 1`), sub-linear (`zoom^-0.35`) when zoomed in.
 * - `'screen'`: constant size on screen (`1 / zoom`).
 */
export function computeUnitZoomScale(
  zoom: number,
  mode: UnitZoomScale,
): number {
  const safeZoom = zoom > 0 && Number.isFinite(zoom) ? zoom : 1;
  switch (mode) {
    case 'screen':
      return 1 / safeZoom;
    case 'damped':
      return safeZoom <= 1 ? 1 : safeZoom ** -0.35;
    case 'map':
      return 1;
  }
}

/**
 * Places a piece and everything drawn around it (rings, badges, banners) at `point`, sized by
 * `scale`. At 1 the transform is a plain translate.
 */
export function pieceTransform(point: Point, scale: number): string {
  const translate = `translate(${point.x}, ${point.y})`;
  return scale === 1 ? translate : `${translate} scale(${scale})`;
}
