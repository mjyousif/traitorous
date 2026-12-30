import type { Unit } from '../../../../types/diplomacy';
import type { Point } from '../../../../types/mapPack';
import {
  bounceLabel,
  opposingStrength,
} from '../../../../utils/battleStrength';
import { getPieceStyleSpec, pieceFootprint } from '../../../MapPiece';
import {
  computeQuadraticCurve,
  resolveMoveTargetPoint,
} from '../../utils/curveGeometry';
import type { LabelRequest, MapBox } from '../../utils/outcomeLabelPlacement';
import type { OrderLayerContext } from './orderLayerContext';

export type OutcomeLabelKind = 'tag' | 'badge';
export type LabelMarkers = 'standard' | 'inkBrass' | 'glass';

/** A past turn's outcome on one order: a red tag (bounced, cut) or a +N support badge. */
export interface OutcomeLabel extends LabelRequest {
  kind: OutcomeLabelKind;
  text: string;
  unitId: string;
}

/** The DISLODGED! banner under a piece, as the standard markers draw it. */
const BANNER = { width: 76, height: 16 };

/** The base width of the torn paper slip path in `inkBrassMarkers.tsx`. */
export const INK_BRASS_SLIP_MIN_WIDTH = 38;

export function inkBrassSlipWidth(text: string): number {
  return Math.max(INK_BRASS_SLIP_MIN_WIDTH, Math.round(text.length * 6.4 + 16));
}

/** How big a label is drawn in each look, so placement keeps it clear of pieces. */
export function labelSize(
  kind: OutcomeLabelKind,
  text: string,
  markers: LabelMarkers,
): { width: number; height: number } {
  if (kind === 'badge') {
    return markers === 'standard'
      ? { width: 32, height: 22 }
      : { width: 24, height: 24 };
  }
  if (markers === 'inkBrass') {
    return { width: inkBrassSlipWidth(text), height: 17 };
  }
  if (markers === 'glass')
    return { width: Math.round(text.length * 6.2 + 16), height: 17 };
  return { width: Math.round(text.length * 6.2 + 14), height: 20 };
}

function isNoConvoyReason(reason: string): boolean {
  const lower = reason.toLowerCase();
  return lower.includes('no convoy') || lower.includes('convoy path missing');
}

/** Every outcome label on a past turn: bounced moves, cut supports, a failed move's +N. */
export function collectOutcomeLabels(
  units: readonly Unit[],
  ctx: OrderLayerContext,
  moveTargetDrawn: (target: string) => boolean,
  mapId: string,
): OutcomeLabel[] {
  const {
    orders,
    isUnitOrderVisible,
    simulationResult,
    supportCountByUnitId,
    getUnitPoint,
    getProvincePoint,
    moveMidpointsByOrigin,
    arrowScale,
    pieceStyle,
  } = ctx;
  const resolutions = simulationResult?.resolutions;
  if (!resolutions) return [];
  const markers = getPieceStyleSpec(pieceStyle).markers;
  // A support for a move nobody drew points at the projected arrow, which starts at the piece.
  const supportedPoint = (province: string) => {
    const holder = units.find(
      (x) => x.province === province && !x.is_dislodged,
    );
    return holder ? getUnitPoint(holder) : getProvincePoint(province);
  };
  const labels: OutcomeLabel[] = [];
  const add = (
    unit: Unit,
    key: string,
    kind: OutcomeLabelKind,
    text: string,
    anchor: Point,
    direction: Point,
  ) =>
    labels.push({
      key,
      kind,
      text,
      unitId: unit.id,
      anchor,
      direction,
      ...labelSize(kind, text, markers),
    });

  for (const u of units) {
    if (!isUnitOrderVisible(u)) continue;
    const o = orders[u.id];
    const res = resolutions[u.id];
    if (!o || !res || !o.target) continue;

    if (
      (o.order_type === 'MOVE' || o.order_type === 'RETREAT') &&
      moveTargetDrawn(o.target)
    ) {
      const p1 = getUnitPoint(u);
      const p2 = resolveMoveTargetPoint(
        mapId,
        u.province,
        o.target,
        getProvincePoint(o.target, o.target_coast),
        ctx.orderScale,
      );
      const { mid } = computeQuadraticCurve(p1, p2, 0.14, arrowScale);
      const dir = { x: p2.x - p1.x, y: p2.y - p1.y };
      const supCount = supportCountByUnitId[u.id] || 0;
      if (res.bounced) {
        const opposing =
          o.order_type === 'MOVE'
            ? opposingStrength(u, units, orders, resolutions)
            : null;
        const text =
          o.order_type === 'MOVE'
            ? bounceLabel(res.attack_strength, opposing)
            : '✕ BOUNCED';
        add(u, `move:${u.id}`, 'tag', text, mid, dir);
      } else if (
        o.order_type === 'MOVE' &&
        !res.succeeded &&
        isNoConvoyReason(res.reason)
      ) {
        add(u, `move:${u.id}`, 'tag', 'NO CONVOY', mid, dir);
      } else if (!res.succeeded && supCount > 0) {
        add(u, `move:${u.id}`, 'badge', `+${supCount}`, mid, dir);
      }
    } else if (
      o.order_type === 'SUPPORT' &&
      o.aux_unit_origin &&
      !u.is_dislodged &&
      !res.succeeded &&
      (res.cut || !res.dislodged)
    ) {
      const from = getUnitPoint(u);
      const to =
        o.aux_unit_origin === o.target
          ? supportedPoint(o.aux_unit_origin)
          : (moveMidpointsByOrigin[o.aux_unit_origin] ??
            computeQuadraticCurve(
              supportedPoint(o.aux_unit_origin),
              getProvincePoint(o.target),
              0.14,
              arrowScale,
            ).mid);
      const isCut = Boolean(res.cut);
      add(
        u,
        `${isCut ? 'cut' : 'void'}:${u.id}`,
        'tag',
        isCut ? 'CUT' : 'VOID',
        { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
        { x: to.x - from.x, y: to.y - from.y },
      );
    }
  }
  return labels;
}

/** What labels must keep clear of: every piece on the board and its DISLODGED! banner. */
export function pieceObstacles(
  units: readonly Unit[],
  ctx: OrderLayerContext,
): MapBox[] {
  const { getUnitPoint, describePiece } = ctx;
  const fit = ctx.pieceFit ?? 1;
  const resolutions = ctx.simulationResult?.resolutions ?? {};
  const held = new Set(
    units.filter((u) => !u.is_dislodged).map((u) => u.province),
  );
  const boxes: MapBox[] = [];
  for (const u of units) {
    const pt = getUnitPoint(u);
    const steppedAside = Boolean(
      (u.is_dislodged && held.has(u.province)) ||
        (ctx.historyView && resolutions[u.id]?.dislodged),
    );
    const { frame } = describePiece(u.province, u.coast);
    const fp = pieceFootprint(frame, u.unit_type);
    boxes.push({
      x0: pt.x + fp.x0 * fit,
      y0: pt.y + fp.y0 * fit,
      x1: pt.x + fp.x1 * fit,
      y1: pt.y + fp.y1 * fit,
    });
    if (u.is_dislodged || resolutions[u.id]?.dislodged) {
      const bannerY = steppedAside ? frame.steppedAsideBannerY : frame.bannerY;
      const y = pt.y + bannerY * fit;
      boxes.push({
        x0: pt.x - (BANNER.width / 2) * fit,
        y0: y - (BANNER.height / 2) * fit,
        x1: pt.x + (BANNER.width / 2) * fit,
        y1: y + (BANNER.height / 2) * fit,
      });
    }
  }
  return boxes;
}
