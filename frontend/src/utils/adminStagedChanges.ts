import type {
  GameState,
  Order,
  Power,
  ProvinceInfo,
  Unit,
  UnitType,
} from '../types/diplomacy';
import {
  buildDefaultHoldOrder,
  mintStagedUnitId,
  resolveUnitPlacement,
} from './adminHelpers';
import { powerShortName } from './powerHelpers';
import { provinceName, unitTypeName } from './turnFormat';

export type StagedChangeKind =
  'destroy' | 'spawn' | 'update' | 'relocate' | 'ownership' | 'order';

export interface StagedChangeEntry {
  id: string;
  kind: StagedChangeKind;
  label: string;
  unitId?: string;
  province?: string;
}

export function ordersHaveSameParameters(a: Order, b: Order): boolean {
  return (
    a.order_type === b.order_type &&
    (a.target ?? null) === (b.target ?? null) &&
    (a.target_coast ?? null) === (b.target_coast ?? null) &&
    (a.aux_unit_origin ?? null) === (b.aux_unit_origin ?? null)
  );
}

export function isUnitUnchangedFromBase(
  baseUnit: Unit | undefined,
  stagedUnit: Unit | undefined,
): boolean {
  return Boolean(
    baseUnit &&
      stagedUnit &&
      baseUnit.province === stagedUnit.province &&
      (baseUnit.coast ?? null) === (stagedUnit.coast ?? null) &&
      baseUnit.power === stagedUnit.power &&
      baseUnit.unit_type === stagedUnit.unit_type,
  );
}

export function computeStagedChanges(
  baseState: Pick<GameState, 'units' | 'ownership' | 'orders'> | null,
  stagedUnits: Unit[],
  stagedOwnership: Record<string, Power>,
  stagedOrders: Record<string, Order>,
  provinces?: Record<string, ProvinceInfo>,
): StagedChangeEntry[] {
  if (!baseState) return [];
  const entries: StagedChangeEntry[] = [];
  const baseById = new Map(baseState.units.map((u) => [u.id, u]));
  const stagedById = new Map(stagedUnits.map((u) => [u.id, u]));

  for (const bu of baseState.units) {
    if (!stagedById.has(bu.id)) {
      entries.push({
        id: `destroy:${bu.id}`,
        kind: 'destroy',
        label: `Destroyed ${powerShortName(bu.power)} ${unitTypeName(bu.unit_type)} in ${provinceName(provinces, bu.province)}`,
        unitId: bu.id,
        province: bu.province,
      });
    }
  }

  for (const u of stagedUnits) {
    const bu = baseById.get(u.id);
    if (!bu) {
      entries.push({
        id: `spawn:${u.id}`,
        kind: 'spawn',
        label: `Spawned ${powerShortName(u.power)} ${unitTypeName(u.unit_type)} at ${provinceName(provinces, u.province)}${u.coast ? ` (${u.coast})` : ''}`,
        unitId: u.id,
        province: u.province,
      });
    } else if (bu.power !== u.power || bu.unit_type !== u.unit_type) {
      entries.push({
        id: `update:${u.id}`,
        kind: 'update',
        label: `Changed ${powerShortName(bu.power)} ${unitTypeName(bu.unit_type)} in ${provinceName(provinces, bu.province)} to ${powerShortName(u.power)} ${unitTypeName(u.unit_type)} in ${provinceName(provinces, u.province)}`,
        unitId: u.id,
        province: u.province,
      });
    } else if (
      bu.province !== u.province ||
      (bu.coast ?? null) !== (u.coast ?? null)
    ) {
      entries.push({
        id: `relocate:${u.id}`,
        kind: 'relocate',
        label: `Relocated ${powerShortName(u.power)} ${unitTypeName(u.unit_type)} from ${provinceName(provinces, bu.province)} to ${provinceName(provinces, u.province)}${u.coast ? ` (${u.coast})` : ''}`,
        unitId: u.id,
        province: u.province,
      });
    }
  }

  const allScs = Array.from(
    new Set([
      ...Object.keys(baseState.ownership),
      ...Object.keys(stagedOwnership),
    ]),
  ).sort();

  for (const prov of allScs) {
    const prevOwner = baseState.ownership[prov] ?? null;
    const nextOwner = stagedOwnership[prov] ?? null;
    if (prevOwner !== nextOwner) {
      const provName = provinceName(provinces, prov);
      entries.push({
        id: `ownership:${prov}`,
        kind: 'ownership',
        label: nextOwner
          ? `Set ownership of ${provName} to ${powerShortName(nextOwner)}`
          : `Reset ownership of ${provName} to Neutral`,
        province: prov,
      });
    }
  }

  for (const [uid, order] of Object.entries(stagedOrders)) {
    const bu = baseById.get(uid);
    const u = stagedById.get(uid);
    if (u && isUnitUnchangedFromBase(bu, u)) {
      const prevOrder = baseState.orders[uid];
      if (prevOrder && !ordersHaveSameParameters(prevOrder, order)) {
        entries.push({
          id: `order:${uid}`,
          kind: 'order',
          label: `Updated order for ${powerShortName(u.power)} ${unitTypeName(u.unit_type)} in ${provinceName(provinces, u.province)}`,
          unitId: uid,
          province: u.province,
        });
      }
    }
  }

  return entries;
}

export function computeStagedDiffLines(
  baseState: Pick<GameState, 'units' | 'ownership' | 'orders'> | null,
  stagedUnits: Unit[],
  stagedOwnership: Record<string, Power>,
  stagedOrders: Record<string, Order>,
  provinces?: Record<string, ProvinceInfo>,
): string[] {
  return computeStagedChanges(
    baseState,
    stagedUnits,
    stagedOwnership,
    stagedOrders,
    provinces,
  ).map((c) => c.label);
}

/** Relocates a staged unit onto `targetProvId`, displacing any existing occupant. */
export function applyStageRelocate(
  stagedUnits: Unit[],
  stagedOrders: Record<string, Order>,
  provinces: Record<string, ProvinceInfo>,
  unitId: string,
  targetProvId: string,
  targetCoast: string | null | undefined,
  showToast: (msg: string) => void,
):
  | { ok: true; provId: string; units: Unit[]; orders: Record<string, Order> }
  | { ok: false } {
  const provId = targetProvId.toUpperCase();
  const unit = stagedUnits.find((u) => u.id === unitId);
  if (!unit) return { ok: false };

  const placement = resolveUnitPlacement(
    unit.unit_type,
    provinces[provId],
    targetCoast,
    showToast,
  );
  if (!placement.ok) return { ok: false };
  const resolvedCoast = placement.coast;

  const displacedIds = stagedUnits
    .filter((u) => u.id !== unitId && !u.is_dislodged && u.province === provId)
    .map((u) => u.id);

  const units = stagedUnits
    .filter((u) => !displacedIds.includes(u.id))
    .map((u) =>
      u.id === unitId ? { ...u, province: provId, coast: resolvedCoast } : u,
    );

  const orders = { ...stagedOrders };
  for (const id of displacedIds) {
    delete orders[id];
  }
  orders[unitId] = buildDefaultHoldOrder(
    unitId,
    unit.power,
    unit.unit_type,
    provId,
    resolvedCoast,
  );

  return { ok: true, provId, units, orders };
}

/** Spawns a new unit or updates power/type/coast of the staged unit on `province`. */
export function applyStageSpawnOrUpdate(
  stagedUnits: Unit[],
  stagedOrders: Record<string, Order>,
  provinces: Record<string, ProvinceInfo>,
  province: string,
  power: Power,
  unitType: UnitType,
  coast: string | null | undefined,
  showToast: (msg: string) => void,
): { ok: true; units: Unit[]; orders: Record<string, Order> } | { ok: false } {
  const provId = province.toUpperCase();
  const placement = resolveUnitPlacement(
    unitType,
    provinces[provId],
    coast,
    showToast,
  );
  if (!placement.ok) return { ok: false };
  const resolvedCoast = placement.coast;

  const existing = stagedUnits.find(
    (u) => !u.is_dislodged && u.province === provId,
  );

  if (existing && existing.power === power && existing.unit_type === unitType) {
    return {
      ok: true,
      units: stagedUnits.map((u) =>
        u.id === existing.id ? { ...u, coast: resolvedCoast } : u,
      ),
      orders: {
        ...stagedOrders,
        [existing.id]: {
          ...(stagedOrders[existing.id] ??
            buildDefaultHoldOrder(
              existing.id,
              power,
              unitType,
              provId,
              resolvedCoast,
            )),
          origin_coast: resolvedCoast,
        },
      },
    };
  }

  const newId = mintStagedUnitId(
    power,
    unitType,
    provId,
    resolvedCoast,
    stagedUnits,
  );
  const newUnit: Unit = {
    id: newId,
    power,
    unit_type: unitType,
    province: provId,
    coast: resolvedCoast,
  };

  const orders = { ...stagedOrders };
  if (existing) delete orders[existing.id];
  orders[newId] = buildDefaultHoldOrder(
    newId,
    power,
    unitType,
    provId,
    resolvedCoast,
  );

  return {
    ok: true,
    units: [
      ...stagedUnits.filter((u) => u.is_dislodged || u.province !== provId),
      newUnit,
    ],
    orders,
  };
}

/** Reverts a single staged edit identified by `changeId` back toward `baseState`. */
export function applyUndoStagedChange(
  baseState: Pick<GameState, 'units' | 'ownership' | 'orders'> | null,
  stagedUnits: Unit[],
  stagedOwnership: Record<string, Power>,
  stagedOrders: Record<string, Order>,
  changeId: string,
): {
  units: Unit[];
  ownership: Record<string, Power>;
  orders: Record<string, Order>;
} {
  const next = {
    units: stagedUnits,
    ownership: stagedOwnership,
    orders: stagedOrders,
  };
  if (!baseState) return next;

  const sepIdx = changeId.indexOf(':');
  if (sepIdx <= 0) return next;
  const kind = changeId.slice(0, sepIdx) as StagedChangeKind;
  const targetId = changeId.slice(sepIdx + 1);
  const baseById = new Map(baseState.units.map((u) => [u.id, u]));

  const clearSpawnedOccupantAt = (
    units: Unit[],
    orders: Record<string, Order>,
    province: string,
    ignoreId?: string,
  ): Unit[] =>
    units.filter((u) => {
      const collides =
        u.id !== ignoreId &&
        !u.is_dislodged &&
        u.province === province &&
        !baseById.has(u.id);
      if (collides) delete orders[u.id];
      return !collides;
    });

  if (kind === 'destroy') {
    const bu = baseById.get(targetId);
    if (!bu || stagedUnits.some((u) => u.id === bu.id)) return next;
    const nextOrders = { ...stagedOrders };
    const cleaned = bu.is_dislodged
      ? [...stagedUnits]
      : clearSpawnedOccupantAt(stagedUnits, nextOrders, bu.province);
    cleaned.push({ ...bu });
    nextOrders[bu.id] = baseState.orders[bu.id]
      ? { ...baseState.orders[bu.id] }
      : buildDefaultHoldOrder(
          bu.id,
          bu.power,
          bu.unit_type,
          bu.province,
          bu.coast ?? null,
        );
    return { units: cleaned, ownership: stagedOwnership, orders: nextOrders };
  }

  if (kind === 'spawn') {
    if (!stagedUnits.some((u) => u.id === targetId)) return next;
    const nextOrders = { ...stagedOrders };
    delete nextOrders[targetId];
    return {
      units: stagedUnits.filter((u) => u.id !== targetId),
      ownership: stagedOwnership,
      orders: nextOrders,
    };
  }

  if (kind === 'update' || kind === 'relocate') {
    const bu = baseById.get(targetId);
    if (!bu) return next;
    const nextOrders = { ...stagedOrders };
    const cleaned =
      kind === 'relocate' && !bu.is_dislodged
        ? clearSpawnedOccupantAt(stagedUnits, nextOrders, bu.province, bu.id)
        : [...stagedUnits];
    const updatedUnits = cleaned.map((u) =>
      u.id === bu.id
        ? {
            ...u,
            power: bu.power,
            unit_type: bu.unit_type,
            province: bu.province,
            coast: bu.coast ?? null,
          }
        : u,
    );
    nextOrders[bu.id] = baseState.orders[bu.id]
      ? { ...baseState.orders[bu.id] }
      : buildDefaultHoldOrder(
          bu.id,
          bu.power,
          bu.unit_type,
          bu.province,
          bu.coast ?? null,
        );
    return {
      units: updatedUnits,
      ownership: stagedOwnership,
      orders: nextOrders,
    };
  }

  if (kind === 'ownership') {
    const nextOwnership = { ...stagedOwnership };
    if (baseState.ownership[targetId]) {
      nextOwnership[targetId] = baseState.ownership[targetId];
    } else {
      delete nextOwnership[targetId];
    }
    return {
      units: stagedUnits,
      ownership: nextOwnership,
      orders: stagedOrders,
    };
  }

  if (kind === 'order') {
    const nextOrders = { ...stagedOrders };
    if (baseState.orders[targetId]) {
      nextOrders[targetId] = { ...baseState.orders[targetId] };
    } else {
      delete nextOrders[targetId];
    }
    return {
      units: stagedUnits,
      ownership: stagedOwnership,
      orders: nextOrders,
    };
  }

  return next;
}

/**
 * Updates `stagedOrders` from incoming `gameState.orders` for untouched units
 * (not in `overriddenIds` and not relocated/modified) so live order changes do
 * not create phantom staged order diffs.
 */
export function mergeLiveUnitOrders(
  gameState: Pick<GameState, 'units' | 'orders'>,
  stagedUnits: Unit[],
  stagedOrders: Record<string, Order>,
  overriddenIds: ReadonlySet<string>,
): Record<string, Order> {
  const stagedById = new Map(stagedUnits.map((u) => [u.id, u]));
  let changed = false;
  const next = { ...stagedOrders };
  for (const u of gameState.units) {
    if (overriddenIds.has(u.id)) continue;
    const staged = stagedById.get(u.id);
    if (!isUnitUnchangedFromBase(u, staged)) {
      continue;
    }
    const liveOrder = gameState.orders[u.id];
    const prevOrder = stagedOrders[u.id];
    if (
      liveOrder &&
      (!prevOrder ||
        !ordersHaveSameParameters(prevOrder, liveOrder) ||
        prevOrder.is_explicit !== liveOrder.is_explicit)
    ) {
      next[u.id] = { ...liveOrder };
      changed = true;
    }
  }
  return changed ? next : stagedOrders;
}
