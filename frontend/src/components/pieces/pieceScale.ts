import { createContext, useContext } from 'react';
import type { Point } from '../../types/mapPack';

/** The player's unit size as a multiple of each piece style's own, for everything on the map. */
export const PieceScaleContext = createContext(1);

export const usePieceScale = (): number => useContext(PieceScaleContext);

/**
 * Places a piece and everything drawn around it (rings, badges, banners) at `point`, sized by
 * `scale`. At 1 the transform is a plain translate.
 */
export function pieceTransform(point: Point, scale: number): string {
  const translate = `translate(${point.x}, ${point.y})`;
  return scale === 1 ? translate : `${translate} scale(${scale})`;
}
