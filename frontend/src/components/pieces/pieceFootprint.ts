import type { PieceBox, PieceFrame, PieceUnitType } from './pieceFrame';
import { ARMY_BLOCK, FLEET_BLOCK } from './styles/BlockPiece';

/** An unscaled token's radius; every round style scales it by its frame's `ringScale`. */
const TOKEN_RADIUS = 18;

/**
 * The box a piece covers, in its own coordinates (its unit point at the origin), so
 * something placed beside it (a label on a past turn's order) can keep clear of it.
 */
export function pieceFootprint(
  frame: PieceFrame,
  unitType?: PieceUnitType,
): PieceBox {
  if (frame.block !== null) {
    const shape = unitType === 'F' ? FLEET_BLOCK : ARMY_BLOCK;
    const s = frame.block;
    return {
      x0: shape.x0 * s,
      y0: shape.y0 * s,
      x1: shape.x1 * s,
      y1: shape.y1 * s,
    };
  }
  const r = TOKEN_RADIUS * frame.ringScale;
  const { x, y } = frame.center;
  return { x0: x - r, y0: y - r, x1: x + r, y1: y + r };
}
