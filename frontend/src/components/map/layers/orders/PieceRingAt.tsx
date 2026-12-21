import type { Point } from '../../../../types/mapPack';
import {
  PieceOutline,
  type PieceUnitType,
  pieceTransform,
} from '../../../MapPiece';
import type { OrderLayerContext } from './orderLayerContext';

/**
 * An order's ring around the piece standing in `province` (a supported unit holding, or a
 * convoying fleet), fitted to that piece's shape in the active style like the units layer's
 * own rings: a circle round a token, a box round a whole flag, the outline of a name plate.
 */
export function PieceRingAt({
  ctx,
  point,
  province,
  coast,
  unitType,
  radius,
  stroke,
  strokeWidth,
  strokeDasharray,
  strokeLinecap,
}: {
  ctx: OrderLayerContext;
  point: Point;
  province: string;
  coast?: string | null;
  unitType?: PieceUnitType;
  /** The ring's size around a classic token, as for `PieceOutline`. */
  radius: number;
  stroke: string;
  strokeWidth: string;
  strokeDasharray?: string;
  strokeLinecap?: 'butt' | 'round' | 'square';
}) {
  const { frame } = ctx.describePiece(province, coast);
  return (
    <g transform={pieceTransform(point, ctx.pieceFit ?? 1)}>
      <PieceOutline
        frame={frame}
        unitType={unitType}
        radius={radius}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeDasharray={strokeDasharray}
        strokeLinecap={strokeLinecap}
      />
    </g>
  );
}
