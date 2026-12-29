import type { PieceBox, PieceUnitType } from './pieceFrame';

/**
 * The shape of the 1901 theme's wooden blocks, in the piece's own coordinates: a painted face
 * seen from above, and under it the side that faces the player.
 */

/** How much of a block's side shows. */
export const BLOCK_DEPTH = 5;
/** The middle of the painted face, which sits high on the block. */
export const FACE_Y = -BLOCK_DEPTH / 2;

/** An army's whole block, centered on the unit point. */
export const ARMY_BLOCK: PieceBox = { x0: -19, y0: -15, x1: 19, y1: 15 };
/** A fleet's: square at the stern, pointed at the bow (right). */
export const FLEET_BLOCK = {
  x0: -23,
  y0: -12.5,
  x1: 23,
  y1: 12.5,
  bowStart: 14,
};

/** The face when `depth` is 0, else the whole block; `grow` moves its edge outward. */
function outline(unitType: PieceUnitType, depth: number, grow = 0): string {
  if (unitType === 'F') {
    const { x0, y0, x1, bowStart } = FLEET_BLOCK;
    const [stern, top] = [x0 - grow, y0 - grow];
    const [bow, tip] = [bowStart + grow * 0.5, x1 + grow * 1.4];
    const bottom = -y0 - BLOCK_DEPTH + depth + grow;
    return `M${stern} ${top}H${bow}L${tip} ${FACE_Y}v${depth}L${bow} ${bottom}H${stern}Z`;
  }
  const { x0, y0, x1 } = ARMY_BLOCK;
  const width = x1 - x0 + 2 * grow - 4;
  const height = -2 * y0 - BLOCK_DEPTH + depth + 2 * grow - 4;
  return (
    `M${x0 - grow + 2} ${y0 - grow}h${width}q2 0 2 2v${height}q0 2 -2 2` +
    `h${-width}q-2 0 -2 -2v${-height}q0 -2 2 -2Z`
  );
}

interface BlockPaths {
  /** The painted face. */
  face: string;
  /** The face and the side under it. */
  whole: string;
  /** A fine line inside the face's edge. */
  inlay: string;
  /** The whole block, spread wider and wider: together they make a soft-edged shadow. */
  shadow: string[];
}

const paths = (unitType: PieceUnitType, inlay: string): BlockPaths => ({
  face: outline(unitType, 0),
  whole: outline(unitType, BLOCK_DEPTH),
  inlay,
  shadow: [2.8, 1.9, 1, 0.1].map((grow) =>
    outline(unitType, BLOCK_DEPTH, grow),
  ),
});

export const BLOCK_PATHS: Record<PieceUnitType, BlockPaths> = {
  A: paths('A', 'M-16.2 -12.5H16.2V7.5H-16.2Z'),
  F: paths('F', 'M-20.6 -10.1H13L19.8 -2.5L13 5.1H-20.6Z'),
};
