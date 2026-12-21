import { createContext, useContext } from 'react';
import type { Point } from '../../types/mapPack';

/** The player's unit size as a multiple of each piece style's own, for everything on the map. */
export const PieceScaleContext = createContext(1);

export const usePieceScale = (): number => useContext(PieceScaleContext);

/** The current zoom-driven multiplier (`1` at or below 100% zoom, `zoom ** -0.35` above). */
export const ZoomScaleContext = createContext(1);

export const useZoomScale = (): number => useContext(ZoomScaleContext);

const DAMPED_ZOOM_EXPONENT = -0.35;

/**
 * Damped zoom multiplier applied to pieces and order layers in board units:
 * - Constant size on the map when zoomed out (`zoom <= 1` → `1`).
 * - Grows slower than the map when zoomed in (`zoom ** -0.35`).
 */
export function computeDampedZoomScale(zoom: number): number {
  const safeZoom = zoom > 0 && Number.isFinite(zoom) ? zoom : 1;
  return safeZoom <= 1 ? 1 : safeZoom ** DAMPED_ZOOM_EXPONENT;
}

/**
 * Places a piece and everything drawn around it (rings, badges, banners) at `point`, sized by
 * `scale`. At 1 the transform is a plain translate.
 */
export function pieceTransform(point: Point, scale: number): string {
  const translate = `translate(${point.x}, ${point.y})`;
  return scale === 1 ? translate : `${translate} scale(${scale})`;
}
