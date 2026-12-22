import type React from 'react';
import { useMemo, useState } from 'react';
import { useMatchRules } from '../../hooks/useMatchRules';
import type {
  Order,
  OrderType,
  Power,
  PowerMeta,
  ProvinceInfo,
  SimulationResult,
  Unit,
  UnitMoveOptions,
} from '../../types/diplomacy';
import { buildDefaultOrderForType } from '../../utils/orderBuilders';
import {
  formatOrderSummary,
  getReachableDestinations,
  getValidRetreatDestinations,
  isOrderIncomplete,
} from '../../utils/orderHelpers';
import type { OrderProgress } from '../../utils/orderProgress';
import type { BoardUnitMark } from '../../utils/themePieces';
import { provinceName, unitTypeName } from '../../utils/turnFormat';
import { Button } from '../ui/Button';
import { BuildSlotCard } from './BuildSlotCard';
import { UnitListFilterBar, type UnitTypeFilter } from './UnitListFilterBar';
import { UnitMacroCard } from './UnitMacroCard';
import styles from './UnitOrderList.module.css';

interface UnitOrderListProps {
  activePower: Power;
  powerMeta: PowerMeta;
  progress: OrderProgress;
  provinces: Record<string, ProvinceInfo>;
  units: Unit[];
  orders: Record<string, Order>;
  ownership?: Record<string, Power>;
  retreats: Record<Power, Record<string, string[]>> | null;
  unitOptions: Record<string, UnitMoveOptions> | null;
  selectedUnitId: string | null;
  hoveredUnitId: string | null;
  simulationResult: SimulationResult | null;
  /** Whether each card shows how its order resolved in the simulation. */
  simActive: boolean;
  isAdjustmentPhase: boolean;
  isRetreatPhase: boolean;
  /** The phone sheet words its hints for a finger. */
  isSheet: boolean;
  compactOrders?: boolean;
  /** True while watching a live match whose orders are masked until resolution. */
  ordersHidden?: boolean;
  hideFilterBar?: boolean;
  unitMark?: BoardUnitMark;
  onSelectUnit: (unitId: string | null) => void;
  onHoverUnit: (unitId: string | null) => void;
  onHighlightProvinces: (provinces: string[]) => void;
  onUpdateOrder: (order: Order) => void;
}

/**
 * Everything inside the scrolling list: the home build slots in winter, then a card for each of
 * the power's units. A fragment, so the panel and the sheet each choose the container.
 */
export const UnitOrderList: React.FC<UnitOrderListProps> = ({
  activePower,
  powerMeta,
  progress,
  provinces,
  units,
  orders,
  ownership,
  retreats,
  unitOptions,
  selectedUnitId,
  hoveredUnitId,
  simulationResult,
  simActive,
  isAdjustmentPhase,
  isRetreatPhase,
  isSheet,
  compactOrders = false,
  ordersHidden = false,
  hideFilterBar = false,
  unitMark = 'icons',
  onSelectUnit,
  onHoverUnit,
  onHighlightProvinces,
  onUpdateOrder,
}) => {
  const {
    unitsByProv,
    myUnits,
    issuesByUnit,
    buildCount,
    buildHomes,
    maxAllowedBuilds,
    assignedBuildsCount,
    neededDisbands,
    assignedDisbandsCount,
    myActiveFieldUnits,
    myDislodgedUnits,
    scCountByPower,
  } = progress;
  const countsText = `${myActiveFieldUnits.length} Units${
    myDislodgedUnits.length > 0
      ? ` (+${myDislodgedUnits.length} Dislodged)`
      : ''
  } • ${scCountByPower[activePower]} SCs`;

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<UnitTypeFilter>('ALL');

  const filteredUnits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return myUnits.filter((unit) => {
      if (typeFilter !== 'ALL' && unit.unit_type !== typeFilter) {
        return false;
      }
      if (!q) return true;
      const pName = provinceName(provinces, unit.province).toLowerCase();
      const pCode = unit.province.toLowerCase();
      const coast = unit.coast?.toLowerCase() ?? '';
      const uType = unitTypeName(unit.unit_type).toLowerCase();
      return (
        pName.includes(q) ||
        pCode.includes(q) ||
        coast.includes(q) ||
        uType.includes(q)
      );
    });
  }, [myUnits, provinces, searchQuery, typeFilter]);

  const handleOrderTypeChange = (unit: Unit, newType: OrderType) => {
    const nextOrder = buildDefaultOrderForType({
      unit,
      newType,
      provinces,
      retreats,
      unitOptions: unitOptions ? (unitOptions[unit.id] ?? null) : null,
    });
    if (nextOrder) onUpdateOrder(nextOrder);
  };

  const { setupTurn } = useMatchRules();
  const showBuildsSection =
    isAdjustmentPhase && buildCount > 0 && buildHomes.length > 0;
  const hintLabel = (
    <span className={styles.macroHint} data-testid="macro-hint">
      {isSheet ? 'Tap a card or the map' : 'Click card or map'}
    </span>
  );

  return (
    <>
      {/* Winter Builds */}
      {showBuildsSection && (
        <div
          className={styles.macroBuildsWrapper}
          data-testid="macro-builds-wrapper"
        >
          <div
            className={styles.macroListHeader}
            data-testid="macro-list-header"
          >
            <span>
              {setupTurn ? 'STARTING UNITS' : 'HOME BUILDS'} (
              {assignedBuildsCount}/{maxAllowedBuilds} ASSIGNED)
            </span>
            {hintLabel}
          </div>
          {buildHomes.map((homeProv) => {
            const bId = `BUILD_${activePower}_${homeProv}`;
            return (
              <BuildSlotCard
                key={homeProv}
                homeProv={homeProv}
                buildOrder={orders[bId]}
                pInfo={provinces[homeProv]}
                activePower={activePower}
                isSelected={selectedUnitId === bId}
                isHovered={hoveredUnitId === bId}
                provinces={provinces}
                unitMark={unitMark}
                compact={compactOrders}
                onSelectUnit={onSelectUnit}
                onHoverUnit={onHoverUnit}
                onHighlightProvinces={onHighlightProvinces}
                onUpdateOrder={onUpdateOrder}
              />
            );
          })}
        </div>
      )}

      {isAdjustmentPhase && buildCount < 0 && (
        <div
          className={styles.macroListHeader}
          data-testid="macro-list-header"
          data-sticky="true"
        >
          <span>
            {`DISBAND UNITS (${assignedDisbandsCount}/${neededDisbands} SELECTED)`}
          </span>
          <span className={styles.macroCounts} data-testid="macro-unit-counts">
            {countsText}
          </span>
          {hintLabel}
        </div>
      )}

      {myUnits.length > 0 && !hideFilterBar && (
        <UnitListFilterBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          typeFilter={typeFilter}
          onTypeFilterChange={setTypeFilter}
        />
      )}

      {myUnits.length > 0 && filteredUnits.length === 0 && (
        <div className={styles.unitFilterEmpty} data-testid="unit-filter-empty">
          <span>No units match your filter.</span>
          <Button
            size="sm"
            data-testid="unit-filter-reset"
            onClick={() => {
              setSearchQuery('');
              setTypeFilter('ALL');
            }}
          >
            Clear
          </Button>
        </div>
      )}

      {filteredUnits.map((unit) => {
        const order = orders[unit.id];
        const isSelected = unit.id === selectedUnitId;
        // An order still being filled in raises no warning until the player moves off the unit.
        const unitIssues =
          isSelected && isOrderIncomplete(order, provinces)
            ? []
            : issuesByUnit[unit.id] || [];
        const hasError = unitIssues.some((i) => i.severity === 'error');
        const hasWarn = unitIssues.some((i) => i.severity === 'warning');
        const isHovered = unit.id === hoveredUnitId;
        const uOpts = unitOptions ? (unitOptions[unit.id] ?? null) : null;
        const summary = formatOrderSummary(order, provinces, unitsByProv);
        const reachable = getReachableDestinations(unit, provinces, uOpts);
        const validRetreats = unit.is_dislodged
          ? getValidRetreatDestinations(unit, retreats, provinces, uOpts)
          : [];
        const simRes = simActive
          ? simulationResult?.resolutions[unit.id]
          : null;
        const isDisbanding = order?.order_type === 'DISBAND';

        return (
          <UnitMacroCard
            key={unit.id}
            unit={unit}
            order={order}
            powerMeta={powerMeta}
            provinces={provinces}
            units={units}
            unitsByProv={unitsByProv}
            orders={orders}
            ownership={ownership}
            reachable={reachable}
            validRetreats={validRetreats}
            unitOptions={uOpts}
            summary={summary}
            unitIssues={unitIssues}
            simRes={simRes}
            isSelected={isSelected}
            isHovered={isHovered}
            hasError={hasError}
            hasWarn={hasWarn}
            isDisbanding={isDisbanding}
            isRetreatPhase={isRetreatPhase}
            isAdjustmentPhase={isAdjustmentPhase}
            buildCount={buildCount}
            disbandsSettled={assignedDisbandsCount >= neededDisbands}
            compact={compactOrders}
            ordersHidden={ordersHidden}
            unitMark={unitMark}
            useNativeSelect={isSheet}
            selectOnOrderTypeChange={!isSheet}
            onSelectUnit={onSelectUnit}
            onHoverUnit={onHoverUnit}
            onHighlightProvinces={onHighlightProvinces}
            onUpdateOrder={onUpdateOrder}
            handleOrderTypeChange={handleOrderTypeChange}
          />
        );
      })}
    </>
  );
};
