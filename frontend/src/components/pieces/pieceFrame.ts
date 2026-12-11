import type { Point } from '../../types/mapPack';
import type { BoardPieceStyle } from '../../utils/themePieces';
import { getPieceStyleSpec } from './pieceStyleSpec';

export type PieceUnitType = 'A' | 'F';

/** A live unit, the simulation's preview at a destination, or a planned winter build. */
export type PieceVariant = 'unit' | 'ghost' | 'build';

/**
 * Whether a piece in a supply centre carries the centre's star itself (`seated`).
 * Elsewhere the star stays on the map.
 */
export function pieceCarriesStar(
  style: BoardPieceStyle,
  isSupplyCenter: boolean,
): boolean {
  return isSupplyCenter && getPieceStyleSpec(style).pieceCarriesStar;
}

/** A rectangle in the piece's own coordinates, its unit point at the origin. */
export interface PieceBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Everything drawn around a piece takes its size and position from this, so rings,
 * badges and banners scale from the shared `baseSize`.
 */
export interface PieceFrame {
  center: Point;
  ringScale: number;
  /**
   * A Kriegsspiel block's scale, for the 1901 theme's pieces: rings follow the block's own
   * shape (an army's rectangle, a fleet's bow-ended block) instead of a circle. Null otherwise.
   */
  block: number | null;
  /** An invisible click target for pieces smaller than the original token. */
  hitRadius: number;
  badgeLeft: Point;
  badgeRight: Point;
  bannerY: number;
  /** How far a dislodged piece steps aside from the unit that took its province. */
  dislodgeOffset: Point;
  /** Where its banner goes then, so the other unit doesn't cover it. */
  steppedAsideBannerY: number;
}

const ORIGIN: Point = { x: 0, y: 0 };

/** How far order arrows stop short of a piece, before the player's Unit size slider. */
export function getPieceArrowScale(style: BoardPieceStyle): number {
  return getPieceStyleSpec(style).baseSize;
}

export function getPieceFrame(style: BoardPieceStyle): PieceFrame {
  const spec = getPieceStyleSpec(style);
  const s = spec.baseSize;
  const isBlock = spec.body === 'block';
  return {
    center: ORIGIN,
    ringScale: isBlock ? 0.72 : s * 1.05,
    block: isBlock ? s : null,
    hitRadius: 11,
    badgeLeft: isBlock ? { x: -12.5, y: -9.5 } : { x: -11, y: -11 },
    badgeRight: isBlock ? { x: 12.5, y: -9.5 } : { x: 10.5, y: -10.5 },
    bannerY: 17,
    dislodgeOffset: { x: 14.3, y: -11.7 },
    steppedAsideBannerY: -17,
  };
}
