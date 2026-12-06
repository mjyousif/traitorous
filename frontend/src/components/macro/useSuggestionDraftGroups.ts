import { useMemo } from 'react';
import { getAllPowers } from '../../map/mapPackStore';
import type { Order, Power, ProvinceInfo, Unit } from '../../types/diplomacy';
import { holdOrder, waiveOrder } from '../../utils/orderBuilders';
import { provinceName, unitTypeName } from '../../utils/turnFormat';
import type { UnitTypeFilter } from './UnitListFilterBar';

export type DraftItem =
  | { kind: 'build'; id: string; homeProv: string; order: Order }
  | { kind: 'unit'; id: string; unit: Unit; order: Order };

export interface DraftPowerGroup {
  power: Power;
  items: DraftItem[];
}

export interface UseSuggestionDraftGroupsParams {
  editablePowers: Power[];
  orders: Order[];
  boardOrders: Record<string, Order>;
  units: Unit[];
  provinces: Record<string, ProvinceInfo>;
  builds: Record<Power, { count: number; homes: string[] }> | null;
  isAdjustmentPhase: boolean;
  isRetreatPhase: boolean;
  searchQuery: string;
  selectedPowers: Power[];
  typeFilter?: UnitTypeFilter;
}

/** Groups eligible units/build slots by power and applies search and nation filters. */
export function useSuggestionDraftGroups({
  editablePowers,
  orders,
  boardOrders,
  units,
  provinces,
  builds,
  isAdjustmentPhase,
  isRetreatPhase,
  searchQuery,
  selectedPowers,
  typeFilter = 'ALL',
}: UseSuggestionDraftGroupsParams) {
  const stagedById = useMemo(() => {
    const byId = new Map<string, Order>();
    for (const order of orders) byId.set(order.unit_id, order);
    return byId;
  }, [orders]);

  const availablePowers = useMemo(() => {
    const allowed = new Set(editablePowers);
    return getAllPowers().filter((p) => allowed.has(p));
  }, [editablePowers]);

  const allGroups = useMemo<DraftPowerGroup[]>(() => {
    return availablePowers
      .map((power) => {
        const items: DraftItem[] = [];
        if (isAdjustmentPhase) {
          const buildInfo = builds?.[power];
          if (buildInfo && buildInfo.count > 0 && buildInfo.homes.length > 0) {
            for (const home of buildInfo.homes) {
              const id = `BUILD_${power}_${home}`;
              const order = stagedById.get(id) ??
                boardOrders[id] ?? {
                  ...waiveOrder(id, power, home),
                  is_explicit: false,
                };
              items.push({ kind: 'build', id, homeProv: home, order });
            }
          } else if (buildInfo && buildInfo.count < 0) {
            for (const unit of units) {
              if (unit.power === power && !unit.is_dislodged) {
                const order =
                  stagedById.get(unit.id) ??
                  boardOrders[unit.id] ??
                  holdOrder(unit, false);
                items.push({ kind: 'unit', id: unit.id, unit, order });
              }
            }
          }
        } else if (isRetreatPhase) {
          for (const unit of units) {
            if (unit.power === power && unit.is_dislodged) {
              const order =
                stagedById.get(unit.id) ??
                boardOrders[unit.id] ??
                holdOrder(unit, false);
              items.push({ kind: 'unit', id: unit.id, unit, order });
            }
          }
        } else {
          for (const unit of units) {
            if (unit.power === power && !unit.is_dislodged) {
              const order =
                stagedById.get(unit.id) ??
                boardOrders[unit.id] ??
                holdOrder(unit, false);
              items.push({ kind: 'unit', id: unit.id, unit, order });
            }
          }
        }
        return { power, items };
      })
      .filter((g) => g.items.length > 0);
  }, [
    availablePowers,
    isAdjustmentPhase,
    isRetreatPhase,
    builds,
    units,
    stagedById,
    boardOrders,
  ]);

  const filteredGroups = useMemo<DraftPowerGroup[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const powerSet = selectedPowers.length > 0 ? new Set(selectedPowers) : null;

    return allGroups
      .filter((g) => !powerSet || powerSet.has(g.power))
      .map((g) => ({
        power: g.power,
        items: g.items.filter((item) => {
          if (typeFilter !== 'ALL') {
            if (item.kind === 'unit' && item.unit.unit_type !== typeFilter) {
              return false;
            }
          }
          if (!q) return true;
          const prov =
            item.kind === 'build' ? item.homeProv : item.unit.province;
          const pName = provinceName(provinces, prov).toLowerCase();
          const pCode = prov.toLowerCase();
          const coast =
            item.kind === 'unit' ? (item.unit.coast?.toLowerCase() ?? '') : '';
          const uType =
            item.kind === 'unit'
              ? unitTypeName(item.unit.unit_type).toLowerCase()
              : 'build';
          return (
            pName.includes(q) ||
            pCode.includes(q) ||
            coast.includes(q) ||
            uType.includes(q)
          );
        }),
      }))
      .filter((g) => g.items.length > 0);
  }, [allGroups, searchQuery, selectedPowers, typeFilter, provinces]);

  return { stagedById, availablePowers, allGroups, filteredGroups };
}
