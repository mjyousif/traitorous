import { getAllPowers } from '../map/mapPackStore';
import type {
  Power,
  ProvinceInfo,
  TurnRecord,
  UnitType,
} from '../types/diplomacy';
import {
  type HistoryActionType,
  matchesHistoryActions,
  matchesHistoryPowers,
} from './historyHelpers';
import type { HistoryOrderEntry } from './historyTurnLog';
import { splitProvinceCode } from './orderHelpers';
import { provinceName, unitTypeName } from './turnFormat';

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

/**
 * Populate Winter Adjustments entries (builds, one summary row per power for builds actually
 * waived, explicit disbands and auto-disbands) into `buckets`.
 */
export function addAdjustmentEntries(
  turn: TurnRecord,
  provinces: Record<string, ProvinceInfo>,
  selectedPowers: readonly Power[],
  selectedActions: readonly HistoryActionType[],
  buckets: Map<Power, HistoryOrderEntry[]>,
  pushGrouped: (
    target: Map<Power, HistoryOrderEntry[]>,
    entry: HistoryOrderEntry,
  ) => void,
) {
  const resMap = turn.resolution?.resolutions ?? {};
  const seenKeys = new Set<string>();
  const builtByPower = new Map<Power, number>();
  const explicitWaivesByPower = new Map<Power, string[]>();

  for (const order of Object.values(turn.orders)) {
    if (order.order_type !== 'BUILD' && order.order_type !== 'WAIVE') continue;
    seenKeys.add(order.unit_id);
    if (order.order_type === 'WAIVE') {
      if (order.is_explicit) {
        const list = explicitWaivesByPower.get(order.power) ?? [];
        list.push(order.origin);
        explicitWaivesByPower.set(order.power, list);
      }
      continue;
    }
    const res = resMap[order.unit_id];
    const succeeded = !res || res.succeeded;
    if (succeeded) {
      builtByPower.set(order.power, (builtByPower.get(order.power) ?? 0) + 1);
    }
    if (!matchesHistoryPowers(order.power, selectedPowers)) continue;
    if (!matchesHistoryActions(order.order_type, selectedActions)) continue;
    const coast = order.origin_coast || order.target_coast;
    const unitWord = unitTypeName(order.unit_type);
    const buildCoast = order.unit_type === 'F' ? coast : null;
    pushGrouped(buckets, {
      id: order.unit_id,
      power: order.power,
      unitType: order.unit_type,
      locationLabel: formatLocationLabel(order.origin, buildCoast, provinces),
      orderType: 'BUILD',
      verb: 'BUILD',
      detail: `Built ${unitWord} in ${provinceName(provinces, order.origin)}${
        order.unit_type === 'F' && coast ? ` (${coast})` : ''
      }`,
      outcomeLabel: res && !res.succeeded ? 'Waived' : 'Built',
      outcomeTone: res && !res.succeeded ? 'neutral' : 'success',
      highlightUnitId: order.unit_id,
      highlightProvinces: collectProvinces(order.origin),
    });
  }

  for (const [key, res] of Object.entries(resMap)) {
    if (seenKeys.has(key) || res.order_type !== 'BUILD') continue;
    const inferredPower = getAllPowers().find((p) =>
      key.startsWith(`BUILD_${p}_`),
    );
    if (!inferredPower) continue;
    if (res.succeeded) {
      builtByPower.set(
        inferredPower,
        (builtByPower.get(inferredPower) ?? 0) + 1,
      );
    }
    if (!matchesHistoryPowers(inferredPower, selectedPowers)) continue;
    if (!matchesHistoryActions('BUILD', selectedActions)) continue;
    const inferredType: UnitType = res.reason.toLowerCase().includes('fleet')
      ? 'F'
      : 'A';
    const loc = provinceName(provinces, res.origin);
    pushGrouped(buckets, {
      id: key,
      power: inferredPower,
      unitType: inferredType,
      locationLabel: loc,
      orderType: 'BUILD',
      verb: 'BUILD',
      detail:
        res.reason || `Built unit in ${provinceName(provinces, res.origin)}`,
      outcomeLabel: 'Built',
      outcomeTone: 'success',
      highlightUnitId: key,
      highlightProvinces: collectProvinces(res.origin),
    });
  }

  const pushWaiveSummary = (
    pwr: Power,
    waivedCount: number,
    homes: string[],
  ) => {
    if (waivedCount <= 0) return;
    if (!matchesHistoryPowers(pwr, selectedPowers)) return;
    if (!matchesHistoryActions('WAIVE', selectedActions)) return;
    pushGrouped(buckets, {
      id: `WAIVE_${pwr}`,
      power: pwr,
      unitType: null,
      iconKind: 'ban',
      locationLabel:
        waivedCount === 1 ? '1 build waived' : `${waivedCount} builds waived`,
      orderType: 'WAIVE',
      verb: 'WAIVE',
      detail: '',
      outcomeLabel: 'Waived',
      outcomeTone: 'neutral',
      highlightUnitId: null,
      highlightProvinces: collectProvinces(...homes),
    });
  };

  if (turn.builds) {
    for (const [pwr, bInfo] of Object.entries(turn.builds) as [
      Power,
      { count: number; homes: string[] },
    ][]) {
      const allowed = Math.max(0, Math.min(bInfo.count, bInfo.homes.length));
      const built = builtByPower.get(pwr) ?? 0;
      pushWaiveSummary(pwr, allowed - built, bInfo.homes);
    }
  } else {
    for (const [pwr, origins] of explicitWaivesByPower.entries()) {
      pushWaiveSummary(pwr, origins.length, origins);
    }
  }

  for (const unit of turn.units) {
    if (!matchesHistoryPowers(unit.power, selectedPowers)) continue;
    const order = turn.orders[unit.id];
    const res = resMap[unit.id];
    const isDisband =
      order?.order_type === 'DISBAND' || res?.order_type === 'DISBAND';
    if (!isDisband) continue;
    if (!matchesHistoryActions('DISBAND', selectedActions)) continue;
    const unitWord = unitTypeName(unit.unit_type);
    const wasExplicit = order?.order_type === 'DISBAND';
    pushGrouped(buckets, {
      id: unit.id,
      power: unit.power,
      unitType: unit.unit_type,
      locationLabel: formatLocationLabel(unit.province, unit.coast, provinces),
      orderType: 'DISBAND',
      verb: 'DISBAND',
      detail:
        !wasExplicit && res?.reason
          ? res.reason
          : `Disbanded ${unitWord} in ${provinceName(provinces, unit.province)}`,
      outcomeLabel: wasExplicit ? 'Disbanded' : 'Auto-disband',
      outcomeTone: 'danger',
      highlightUnitId: unit.id,
      highlightProvinces: collectProvinces(unit.province),
    });
  }
}
