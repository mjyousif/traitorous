import { useMemo, useState } from 'react';
import type {
  Order,
  OrderType,
  Power,
  ProvinceInfo,
  Unit,
  UnitMoveOptions,
} from '../../types/diplomacy';
import { buildDefaultOrderForType } from '../../utils/orderBuilders';
import { indexActiveUnitsByProvince } from '../../utils/orderProgress';
import type { UnitTypeChip } from './SuggestionDraftFilters';
import type { UnitTypeFilter } from './UnitListFilterBar';
import { useSuggestionDraftGroups } from './useSuggestionDraftGroups';

export interface UseDraftOrderControlsParams {
  editablePowers: Power[];
  orders: Order[];
  boardOrders: Record<string, Order>;
  units: Unit[];
  provinces: Record<string, ProvinceInfo>;
  builds: Record<Power, { count: number; homes: string[] }> | null;
  retreats: Record<Power, Record<string, string[]>> | null;
  unitOptions: Record<string, UnitMoveOptions> | null;
  isAdjustmentPhase: boolean;
  isRetreatPhase: boolean;
  onOrderReady: (order: Order) => void;
  includeUnitTypeFilter?: boolean;
}

/** Shared search/filter/grouping and order-type mutation logic for draft/hypothetical sidebars. */
export function useDraftOrderControls({
  editablePowers,
  orders,
  boardOrders,
  units,
  provinces,
  builds,
  retreats,
  unitOptions,
  isAdjustmentPhase,
  isRetreatPhase,
  onOrderReady,
  includeUnitTypeFilter = false,
}: UseDraftOrderControlsParams) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPowers, setSelectedPowers] = useState<Power[]>([]);
  const [selectedUnitTypes, setSelectedUnitTypes] = useState<UnitTypeChip[]>(
    [],
  );
  const typeFilter: UnitTypeFilter =
    includeUnitTypeFilter && selectedUnitTypes.length === 1
      ? selectedUnitTypes[0]
      : 'ALL';

  const unitsByProv = useMemo(() => indexActiveUnitsByProvince(units), [units]);

  const groups = useSuggestionDraftGroups({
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
    typeFilter,
  });

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    selectedPowers.length > 0 ||
    typeFilter !== 'ALL';

  const clearAllFilters = () => {
    setSearchQuery('');
    setSelectedPowers([]);
    if (includeUnitTypeFilter) setSelectedUnitTypes([]);
  };

  const handleOrderTypeChange = (unit: Unit, newType: OrderType) => {
    const nextOrder = buildDefaultOrderForType({
      unit,
      newType,
      provinces,
      retreats,
      unitOptions: unitOptions ? (unitOptions[unit.id] ?? null) : null,
    });
    if (nextOrder) onOrderReady(nextOrder);
  };

  return {
    searchQuery,
    setSearchQuery,
    selectedPowers,
    setSelectedPowers,
    selectedUnitTypes,
    setSelectedUnitTypes,
    unitsByProv,
    hasActiveFilters,
    clearAllFilters,
    handleOrderTypeChange,
    ...groups,
  };
}
