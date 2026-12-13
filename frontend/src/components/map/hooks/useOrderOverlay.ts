import { useCallback, useMemo } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type {
  Order,
  OrderResolution,
  Power,
  ProvinceInfo,
  Unit,
  ValidationIssue,
} from '../../../types/diplomacy';
import type { Point } from '../../../types/mapPack';
import {
  type HistoryActionType,
  matchesHistoryActions,
  matchesHistoryPowers,
} from '../../../utils/historyHelpers';
import { canUnitSupportInto } from '../../../utils/orderHelpers';
import {
  computeQuadraticCurve,
  resolveMoveTargetPoint,
} from '../utils/curveGeometry';

export interface UseOrderOverlayOptions {
  units: Unit[];
  orders: Record<string, Order>;
  provinces: Record<string, ProvinceInfo>;
  issues: ValidationIssue[];
  unitsByProv: Record<string, Unit>;
  activePower: Power;
  canEditAnyPower: boolean;
  /** Optional override for live order visibility: true draws every power, false draws only activePower. */
  showAllMoves?: boolean;
  historyView: boolean;
  historyPowers: readonly Power[];
  historyActions?: readonly HistoryActionType[];
  isRetreatPhase: boolean;
  isAdjustmentPhase: boolean;
  getUnitPoint: (unit: Unit) => Point;
  getProvincePoint: (provCode: string, coast?: string | null) => Point;
  /** How far the active piece style pushes arrows off a piece. */
  arrowScale: number;
  /**
   * A move suggestion is on the map: only these units' orders are drawn, whoever owns them.
   * Null otherwise.
   */
  visibleUnitIds?: ReadonlySet<string> | null;
  /**
   * Active simulation or past-turn resolutions. When present, failed supports
   * (cut, dislodged, void) are excluded from supportCountByUnitId.
   */
  resolutions?: Readonly<Record<string, OrderResolution>> | null;
}

export interface OrderOverlay {
  issuesByUnit: Record<string, ValidationIssue[]>;
  issuesByProvince: Record<string, ValidationIssue[]>;
  /** Whose orders are drawn: the player's own, everyone's in the sandbox, or a past turn's. */
  isUnitOrderVisible: (u: Unit) => boolean;
  /** Valid supports each moving or holding unit receives, among the orders drawn. */
  supportCountByUnitId: Record<string, number>;
  /** The middle of each move arrow, by origin, where a support line points. */
  moveMidpointsByOrigin: Record<string, Point>;
}

const NO_HISTORY_ACTIONS: readonly HistoryActionType[] = [];

/** What the order arrows and unit badges need to know about the orders on the board. */
export function useOrderOverlay({
  units,
  orders,
  provinces,
  issues,
  unitsByProv,
  activePower,
  canEditAnyPower,
  showAllMoves,
  historyView,
  historyPowers,
  historyActions = NO_HISTORY_ACTIONS,
  isRetreatPhase,
  isAdjustmentPhase,
  getUnitPoint,
  getProvincePoint,
  arrowScale,
  visibleUnitIds = null,
  resolutions = null,
}: UseOrderOverlayOptions): OrderOverlay {
  const { issuesByUnit, issuesByProvince } = useMemo(() => {
    // Only show issues for activePower unless foreign units can be edited
    const visibleIssues = canEditAnyPower
      ? issues
      : issues.filter((i) => i.power === activePower);

    const byUnit: Record<string, ValidationIssue[]> = {};
    const byProvince: Record<string, ValidationIssue[]> = {};
    for (const iss of visibleIssues) {
      for (const uid of iss.unit_ids) {
        if (!byUnit[uid]) byUnit[uid] = [];
        byUnit[uid].push(iss);
      }
      if (iss.severity !== 'info') {
        for (const pid of iss.provinces) {
          if (!byProvince[pid]) byProvince[pid] = [];
          byProvince[pid].push(iss);
        }
      }
    }
    return { issuesByUnit: byUnit, issuesByProvince: byProvince };
  }, [issues, canEditAnyPower, activePower]);

  // Filter which units' orders are visible on the map:
  const isUnitOrderVisible = useCallback(
    (u: Unit) =>
      visibleUnitIds
        ? visibleUnitIds.has(u.id)
        : historyView
          ? matchesHistoryPowers(u.power, historyPowers) &&
            matchesHistoryActions(orders[u.id]?.order_type, historyActions)
          : showAllMoves !== undefined
            ? showAllMoves || u.power === activePower
            : canEditAnyPower || u.power === activePower,
    [
      visibleUnitIds,
      historyView,
      historyPowers,
      historyActions,
      orders,
      showAllMoves,
      canEditAnyPower,
      activePower,
    ],
  );

  // Count how many valid supports each moving/holding unit receives among visible orders
  const supportCountByUnitId = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!isRetreatPhase && !isAdjustmentPhase) {
      for (const u of units) {
        if (!isUnitOrderVisible(u) || u.is_dislodged) continue;
        const o = orders[u.id];
        if (o && o.order_type === 'SUPPORT' && o.aux_unit_origin && o.target) {
          const supRes = resolutions?.[u.id];
          if (supRes && (!supRes.succeeded || supRes.cut || supRes.dislodged)) {
            continue;
          }
          const targetUnit = unitsByProv[o.aux_unit_origin];
          if (targetUnit) {
            const targetOrder = isUnitOrderVisible(targetUnit)
              ? orders[targetUnit.id]
              : undefined;
            const isHoldSup = o.aux_unit_origin === o.target;
            if (
              (isHoldSup &&
                (!targetOrder || targetOrder.order_type !== 'MOVE')) ||
              (!isHoldSup &&
                targetOrder?.order_type === 'MOVE' &&
                targetOrder?.target === o.target)
            ) {
              if (canUnitSupportInto(u, o.target, provinces)) {
                counts[targetUnit.id] = (counts[targetUnit.id] || 0) + 1;
              }
            }
          }
        }
      }
    }
    return counts;
  }, [
    units,
    orders,
    unitsByProv,
    provinces,
    isUnitOrderVisible,
    isRetreatPhase,
    isAdjustmentPhase,
    resolutions,
  ]);

  const { provinceGeometry } = useMapPack();

  // Precompute Move midpoints so Support arrows point directly to the move arrow they support
  const moveMidpointsByOrigin = useMemo(() => {
    const midpoints: Record<string, Point> = {};
    for (const u of units) {
      if (!isUnitOrderVisible(u) || u.is_dislodged) continue;
      const o = orders[u.id];
      if (
        o &&
        o.order_type === 'MOVE' &&
        o.target &&
        provinceGeometry[o.target]
      ) {
        const p1 = getUnitPoint(u);
        const p2 = resolveMoveTargetPoint(
          u.province,
          o.target,
          getProvincePoint(o.target, o.target_coast),
        );
        const { mid } = computeQuadraticCurve(p1, p2, 0.14, arrowScale);
        midpoints[u.province] = mid;
      }
    }
    return midpoints;
  }, [
    units,
    orders,
    isUnitOrderVisible,
    provinceGeometry,
    getUnitPoint,
    getProvincePoint,
    arrowScale,
  ]);

  return {
    issuesByUnit,
    issuesByProvince,
    isUnitOrderVisible,
    supportCountByUnitId,
    moveMidpointsByOrigin,
  };
}
