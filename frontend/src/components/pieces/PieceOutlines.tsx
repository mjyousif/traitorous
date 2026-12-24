import { ARMY_BLOCK, BLOCK_DEPTH, FLEET_BLOCK } from './blockShape';
import type { PieceFrame, PieceUnitType } from './pieceFrame';

interface OutlinePaint {
  fill: string;
  stroke: string;
  strokeWidth: string | number;
  strokeDasharray?: string;
  strokeOpacity?: string | number;
  strokeLinecap?: 'butt' | 'round' | 'square';
  opacity?: string | number;
}

type Pt = [number, number];

/** How far a ring of `radius` (sized for a classic token) stands off a Kriegsspiel block. */
const outlinePad = (radius: number) => (radius - 17) * 0.55;

const toPoints = (points: Pt[]) =>
  points.map(([x, y]) => `${x},${y}`).join(' ');

/**
 * A Kriegsspiel block at `scale`, grown by `pad`: an army's rectangle, or a fleet's block with
 * its bow, every edge moved straight out. The bow's tip is as tall as the block is deep.
 */
function blockOutline(
  scale: number,
  pad: number,
  unitType?: PieceUnitType,
): Pt[] {
  if (unitType !== 'F') {
    const { x0, y0, x1, y1 } = ARMY_BLOCK;
    return [
      [x0 * scale - pad, y0 * scale - pad],
      [x1 * scale + pad, y0 * scale - pad],
      [x1 * scale + pad, y1 * scale + pad],
      [x0 * scale - pad, y1 * scale + pad],
    ];
  }
  const { x0, x1, y1, bowStart } = FLEET_BLOCK;
  const half = (BLOCK_DEPTH / 2) * scale;
  const hh = y1 * scale - half;
  const point = (x1 - bowStart) * scale;
  const slant = Math.hypot(point, hh);
  const corner = bowStart * scale + (pad * (slant - point)) / hh;
  const tip = x1 * scale + (pad * slant) / hh;
  const top = hh + pad + half;
  const stern = x0 * scale - pad;
  return [
    [stern, -top],
    [corner, -top],
    [tip, -half],
    [tip, half],
    [corner, top],
    [stern, top],
  ];
}

/**
 * A ring around a piece. `radius` is the unscaled ring size, which each piece style scales
 * via `frame.ringScale` (or a Kriegsspiel block's own shape when `frame.block` is set).
 */
export function PieceOutline({
  frame,
  radius,
  unitType,
  ...paint
}: {
  frame: PieceFrame;
  radius: number;
  unitType?: PieceUnitType;
} & OutlinePaint) {
  if (frame.block) {
    return (
      <polygon
        points={toPoints(
          blockOutline(frame.block, outlinePad(radius), unitType),
        )}
        strokeLinejoin="round"
        {...paint}
      />
    );
  }
  return (
    <circle
      cx={frame.center.x}
      cy={frame.center.y}
      r={radius * frame.ringScale}
      {...paint}
    />
  );
}

const HOLD_RING = [
  [0, -22],
  [16, -16],
  [22, 0],
  [16, 16],
  [0, 22],
  [-16, 16],
  [-22, 0],
  [-16, -16],
];

/**
 * The eight-sided ring around a unit that is holding. A Kriegsspiel block's follows the
 * block's own shape instead.
 */
export function PieceHoldOutline({
  frame,
  unitType,
  ...paint
}: { frame: PieceFrame; unitType?: PieceUnitType } & OutlinePaint) {
  if (frame.block) {
    return (
      <PieceOutline frame={frame} radius={22} unitType={unitType} {...paint} />
    );
  }
  const points = HOLD_RING.map(
    ([x, y]) =>
      `${x * frame.ringScale + frame.center.x},${y * frame.ringScale + frame.center.y}`,
  ).join(' ');
  return <polygon points={points} {...paint} />;
}

/**
 * Keeps a piece easy to click. On a phone `minRadius` makes it finger-sized; it is
 * transparent, so nothing looks different.
 */
export function PieceHitArea({
  frame,
  minRadius = 0,
}: {
  frame: PieceFrame;
  minRadius?: number;
}) {
  const radius = Math.max(frame.hitRadius, minRadius);
  if (radius === 0) return null;
  return (
    <circle
      cx={frame.center.x}
      cy={frame.center.y}
      r={radius}
      fill="transparent"
    />
  );
}
