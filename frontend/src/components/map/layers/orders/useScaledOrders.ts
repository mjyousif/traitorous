import type { Point } from '../../../../types/mapPack';
import { usePieceScale } from '../../../MapPiece';
import type { OrderLayerContext } from './orderLayerContext';

/** Orders change size by this fraction of the pieces' change, so they stay close to standard. */
const ORDER_SHARE = 1 / 3;

/**
 * Sizes a whole layer of orders (lines, arrowheads, dashes, badges and tags) by a share of the
 * player's unit size. The layer is wrapped in `transform`, so the context it draws from has
 * every board point and the arrow inset divided by the same scale: orders still start at the
 * edge of a piece. Rings and ghosts fitted to a piece draw at `pieceFit`, the full unit size.
 */
export function useScaledOrders(ctx: OrderLayerContext): {
  ctx: OrderLayerContext;
  transform: string | undefined;
} {
  const pieceScale = usePieceScale();
  const scale = 1 + (pieceScale - 1) * ORDER_SHARE;
  if (pieceScale === 1) return { ctx, transform: undefined };
  const shrink = ({ x, y }: Point): Point => ({
    x: x / scale,
    y: y / scale,
  });
  return {
    transform: `scale(${scale})`,
    ctx: {
      ...ctx,
      orderScale: scale,
      pieceFit: pieceScale / scale,
      arrowScale: ctx.arrowScale / scale,
      getUnitPoint: (unit) => shrink(ctx.getUnitPoint(unit)),
      getProvincePoint: (province, coast) =>
        shrink(ctx.getProvincePoint(province, coast)),
      moveMidpointsByOrigin: Object.fromEntries(
        Object.entries(ctx.moveMidpointsByOrigin).map(([origin, mid]) => [
          origin,
          shrink(mid),
        ]),
      ),
    },
  };
}
