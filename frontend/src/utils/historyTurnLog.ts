import { getAllPowers } from '../map/mapPackStore';
import type {
  Order,
  OrderResolution,
  Power,
  ProvinceInfo,
  TurnRecord,
  UnitType,
} from '../types/diplomacy';
import { addAdjustmentEntries } from './historyAdjustmentEntries';
import {
  type HistoryActionType,
  matchesHistoryActions,
  matchesHistoryPowers,
} from './historyHelpers';
import {
  collectOwnershipChanges,
  type HistoryOwnershipChange,
} from './historyOwnershipChanges';
import { holdOrder } from './orderBuilders';
import { formatOrderSummary, splitProvinceCode } from './orderHelpers';
import { indexActiveUnitsByProvince } from './orderProgress';
import { provinceName, unitTypeName } from './turnFormat';

export type { HistoryOwnershipChange };

export type HistoryOutcomeTone =
  'success' | 'danger' | 'warning' | 'neutral' | 'admin';

export interface HistoryOrderEntry {
  id: string;
  power: Power;
  unitType: UnitType | null;
  iconKind?: 'ban';
  /** What the action filters compare; `verb` is only what the row shows. */
  orderType: Order['order_type'];
  locationLabel: string;
  verb: string;
  detail: string;
  outcomeLabel: string;
  outcomeTone: HistoryOutcomeTone;
  reason?: string;
  /** Map unit or build id to highlight when hovering/clicking this row. */
  highlightUnitId: string | null;
  /** Map provinces (origin, target, aux origin) to highlight when hovering/clicking this row. */
  highlightProvinces: string[];
}

export interface HistoryPowerGroup {
  power: Power;
  entries: HistoryOrderEntry[];
}

export type HistoryPhaseKind =
  'Movement' | 'Retreats' | 'Adjustments' | 'Admin';

export interface HistoryTurnLog {
  phaseKind: HistoryPhaseKind;
  groups: HistoryPowerGroup[];
  ownershipChanges: HistoryOwnershipChange[];
  adminNotes: string[];
  totalCount: number;
}

function formatLocationLabel(
  province: string,
  coast: string | null | undefined,
  provinces: Record<string, ProvinceInfo>,
): string {
  const coastSuffix = coast ? ` (${coast})` : '';
  return `${provinceName(provinces, province)}${coastSuffix}`;
}

function collectProvinces(...codes: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  for (const code of codes) {
    if (!code) continue;
    seen.add(splitProvinceCode(code).base);
  }
  return Array.from(seen);
}

function dislodgedOutcome(res: OrderResolution): {
  label: string;
  tone: HistoryOutcomeTone;
  includeReason: boolean;
} {
  const lower = res.reason.toLowerCase();
  const destroyed =
    lower.includes('no valid retreat') || lower.includes('unit destroyed');
  return {
    label: destroyed ? 'Destroyed' : 'Dislodged',
    tone: 'danger',
    includeReason: true,
  };
}

function outcomeForMovement(
  orderType: Order['order_type'],
  res: OrderResolution | undefined,
): { label: string; tone: HistoryOutcomeTone; includeReason: boolean } {
  if (!res) return { label: 'Resolved', tone: 'neutral', includeReason: false };
  if (orderType === 'HOLD') {
    return res.dislodged
      ? dislodgedOutcome(res)
      : { label: 'Held', tone: 'neutral', includeReason: false };
  }
  if (orderType === 'MOVE') {
    if (res.dislodged) return dislodgedOutcome(res);
    if (res.bounced)
      return { label: 'Bounced', tone: 'danger', includeReason: true };
    if (!res.succeeded)
      return { label: 'Failed', tone: 'danger', includeReason: true };
    return { label: 'Succeeded', tone: 'success', includeReason: false };
  }
  if (res.dislodged) return dislodgedOutcome(res);
  if (res.cut) return { label: 'Cut', tone: 'warning', includeReason: true };
  if (!res.succeeded)
    return { label: 'Failed', tone: 'danger', includeReason: true };
  return { label: 'Succeeded', tone: 'success', includeReason: false };
}

function pushGrouped(
  buckets: Map<Power, HistoryOrderEntry[]>,
  entry: HistoryOrderEntry,
) {
  const list = buckets.get(entry.power);
  if (list) list.push(entry);
  else buckets.set(entry.power, [entry]);
}

function addAdminTurnEntries(
  turn: TurnRecord,
  provinces: Record<string, ProvinceInfo>,
  selectedPowers: readonly Power[],
  buckets: Map<Power, HistoryOrderEntry[]>,
  ownershipChangeCount: number,
): string[] {
  for (const order of Object.values(turn.orders)) {
    if (!matchesHistoryPowers(order.power, selectedPowers)) continue;
    if (order.order_type === 'HOLD' && !order.is_explicit) continue;
    const coast = order.origin_coast || order.target_coast;
    const unitWord = unitTypeName(order.unit_type);
    const locationLabel = formatLocationLabel(order.origin, coast, provinces);
    if (order.order_type === 'BUILD') {
      pushGrouped(buckets, {
        id: `adm_${order.unit_id}`,
        power: order.power,
        unitType: order.unit_type,
        locationLabel,
        orderType: 'BUILD',
        verb: 'SPAWN',
        detail: `Spawned ${unitWord} in ${provinceName(provinces, order.origin)}${coast ? ` (${coast})` : ''}`,
        outcomeLabel: 'Added',
        outcomeTone: 'success',
        highlightUnitId: order.unit_id,
        highlightProvinces: collectProvinces(order.origin),
      });
    } else if (order.order_type === 'DISBAND') {
      pushGrouped(buckets, {
        id: `adm_${order.unit_id}`,
        power: order.power,
        unitType: order.unit_type,
        locationLabel,
        orderType: 'DISBAND',
        verb: 'REMOVE',
        detail: `Removed ${unitWord} in ${provinceName(provinces, order.origin)}`,
        outcomeLabel: 'Removed',
        outcomeTone: 'danger',
        highlightUnitId: order.unit_id,
        highlightProvinces: collectProvinces(order.origin),
      });
    } else if (order.order_type === 'MOVE' && order.target) {
      const targetCoast = order.target_coast ? ` (${order.target_coast})` : '';
      pushGrouped(buckets, {
        id: `adm_${order.unit_id}`,
        power: order.power,
        unitType: order.unit_type,
        locationLabel,
        orderType: 'MOVE',
        verb: 'RELOCATE',
        detail: `Relocated → ${provinceName(provinces, order.target)}${targetCoast}`,
        outcomeLabel: 'Moved',
        outcomeTone: 'neutral',
        highlightUnitId: order.unit_id,
        highlightProvinces: collectProvinces(order.origin, order.target),
      });
    }
  }

  const summary = turn.resolution?.summary ?? [];
  const matchesSelected = (line: string) =>
    selectedPowers.length === 0 || selectedPowers.some((p) => line.includes(p));
  return buckets.size === 0 && ownershipChangeCount === 0
    ? summary
        .filter(matchesSelected)
        .map((line) => line.replace(/^\[ADMIN OVERRIDE\]\s*/i, ''))
    : summary
        .filter(
          (line) => line.includes('Updated order') && matchesSelected(line),
        )
        .map((line) => line.replace(/^\[ADMIN OVERRIDE\]\s*/i, ''));
}

function addRetreatEntries(
  turn: TurnRecord,
  provinces: Record<string, ProvinceInfo>,
  selectedPowers: readonly Power[],
  buckets: Map<Power, HistoryOrderEntry[]>,
) {
  const resMap = turn.resolution?.resolutions ?? {};
  for (const unit of turn.units) {
    if (!matchesHistoryPowers(unit.power, selectedPowers)) continue;
    const order = turn.orders[unit.id];
    const res = resMap[unit.id];
    const activeInRetreats =
      unit.is_dislodged ||
      order?.order_type === 'RETREAT' ||
      order?.order_type === 'DISBAND' ||
      res?.order_type === 'RETREAT' ||
      res?.order_type === 'DISBAND';
    if (!activeInRetreats) continue;

    const locationLabel = formatLocationLabel(
      unit.province,
      unit.coast,
      provinces,
    );
    const target = order?.target ?? res?.target;
    const targetCoast = order?.target_coast ? ` (${order.target_coast})` : '';
    if (order?.order_type === 'RETREAT' && target) {
      const outcomeLabel = res?.succeeded
        ? 'Retreated'
        : res?.bounced
          ? 'Bounced'
          : 'Disbanded';
      pushGrouped(buckets, {
        id: unit.id,
        power: unit.power,
        unitType: unit.unit_type,
        locationLabel,
        orderType: 'RETREAT',
        verb: 'RETREAT',
        detail: `Retreat → ${provinceName(provinces, target)}${targetCoast}`,
        outcomeLabel,
        outcomeTone: res?.succeeded ? 'success' : 'danger',
        reason: !res?.succeeded ? res?.reason : undefined,
        highlightUnitId: unit.id,
        highlightProvinces: collectProvinces(unit.province, target),
      });
    } else {
      pushGrouped(buckets, {
        id: unit.id,
        power: unit.power,
        unitType: unit.unit_type,
        locationLabel,
        orderType: 'DISBAND',
        verb: 'DISBAND',
        detail: `Disbanded in ${provinceName(provinces, unit.province)}`,
        outcomeLabel: 'Disbanded',
        outcomeTone: 'danger',
        reason:
          res?.reason && res.reason !== 'Disbanded per orders.'
            ? res.reason
            : undefined,
        highlightUnitId: unit.id,
        highlightProvinces: collectProvinces(unit.province),
      });
    }
  }
}

function addMovementEntries(
  turn: TurnRecord,
  provinces: Record<string, ProvinceInfo>,
  selectedPowers: readonly Power[],
  selectedActions: readonly HistoryActionType[],
  buckets: Map<Power, HistoryOrderEntry[]>,
) {
  const resMap = turn.resolution?.resolutions ?? {};
  const unitsByProv = indexActiveUnitsByProvince(turn.units);

  for (const unit of turn.units) {
    if (!matchesHistoryPowers(unit.power, selectedPowers)) continue;
    const order = turn.orders[unit.id];
    const orderType = order?.order_type ?? 'HOLD';
    if (!matchesHistoryActions(orderType, selectedActions)) continue;
    const summary = formatOrderSummary(
      order ?? holdOrder(unit, false),
      provinces,
      unitsByProv,
    );
    const res = resMap[unit.id];
    const outcome = outcomeForMovement(orderType, res);
    pushGrouped(buckets, {
      id: unit.id,
      power: unit.power,
      unitType: unit.unit_type,
      locationLabel: formatLocationLabel(unit.province, unit.coast, provinces),
      orderType,
      verb: summary.verb,
      detail: summary.targetText,
      outcomeLabel: outcome.label,
      outcomeTone: outcome.tone,
      reason: outcome.includeReason ? res?.reason : undefined,
      highlightUnitId: unit.id,
      highlightProvinces: collectProvinces(
        unit.province,
        order?.aux_unit_origin,
        order?.target,
      ),
    });
  }
}

/**
 * Group everything that happened in a past `TurnRecord` (movements, retreats, winter adjustments,
 * or admin edits) by nation, filtered to `selectedPowers` and `selectedActions` (on Movement phases).
 */
export function buildHistoryTurnLog(
  turn: TurnRecord,
  provinces: Record<string, ProvinceInfo>,
  selectedPowers: readonly Power[],
  selectedActions: readonly HistoryActionType[] = [],
  /** Countries the match leaves out (`GameRules.inactive_powers`). */
  inactive: readonly Power[] = [],
): HistoryTurnLog {
  const buckets = new Map<Power, HistoryOrderEntry[]>();
  const phaseKind: HistoryPhaseKind =
    turn.phase === 'Admin'
      ? 'Admin'
      : turn.phase === 'Adjustments' || turn.season === 'Winter'
        ? 'Adjustments'
        : turn.phase === 'Retreats'
          ? 'Retreats'
          : 'Movement';

  const ownershipChanges = collectOwnershipChanges(
    turn,
    provinces,
    selectedPowers,
    inactive,
  );
  let adminNotes: string[] = [];

  if (phaseKind === 'Admin') {
    adminNotes = addAdminTurnEntries(
      turn,
      provinces,
      selectedPowers,
      buckets,
      ownershipChanges.length,
    );
  } else if (phaseKind === 'Adjustments') {
    addAdjustmentEntries(
      turn,
      provinces,
      selectedPowers,
      selectedActions,
      buckets,
      pushGrouped,
    );
  } else if (phaseKind === 'Retreats') {
    addRetreatEntries(turn, provinces, selectedPowers, buckets);
  } else {
    addMovementEntries(
      turn,
      provinces,
      selectedPowers,
      selectedActions,
      buckets,
    );
  }

  const groups: HistoryPowerGroup[] = getAllPowers().flatMap((pwr) => {
    const list = buckets.get(pwr);
    return list && list.length > 0 ? [{ power: pwr, entries: list }] : [];
  });

  const groupCount = groups.reduce((sum, g) => sum + g.entries.length, 0);
  return {
    phaseKind,
    groups,
    ownershipChanges,
    adminNotes,
    totalCount: groupCount + ownershipChanges.length + adminNotes.length,
  };
}
