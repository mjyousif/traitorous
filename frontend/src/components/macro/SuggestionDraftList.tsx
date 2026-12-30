import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type {
  Order,
  OrderType,
  Power,
  ProvinceInfo,
  SimulationResult,
  Unit,
  UnitMoveOptions,
  ValidationIssue,
} from '../../types/diplomacy';
import {
  disbandsSettled,
  formatOrderSummary,
  getReachableDestinations,
  getValidRetreatDestinations,
  isOrderIncomplete,
} from '../../utils/orderHelpers';
import type { BoardUnitMark } from '../../utils/themePieces';
import { PowerFlag } from '../ui/PowerFlag';
import { BuildSlotCard } from './BuildSlotCard';
import historyStyles from './HistoryTurnPanel.module.css';
import styles from './SuggestionDraftSidebar.module.css';
import { UnitMacroCard } from './UnitMacroCard';
import type { DraftPowerGroup } from './useSuggestionDraftGroups';

export interface SuggestionDraftListProps {
  groups: DraftPowerGroup[];
  stagedById: Map<string, Order>;
  provinces: Record<string, ProvinceInfo>;
  units: Unit[];
  unitsByProv: Record<string, Unit>;
  boardOrders: Record<string, Order>;
  ownership?: Record<string, Power>;
  builds: Record<Power, { count: number; homes: string[] }> | null;
  retreats: Record<Power, Record<string, string[]>> | null;
  unitOptions: Record<string, UnitMoveOptions> | null;
  selectedUnitId: string | null;
  hoveredUnitId: string | null;
  isAdjustmentPhase: boolean;
  isRetreatPhase: boolean;
  compactOrders: boolean;
  unitMark: BoardUnitMark;
  isSheet: boolean;
  onSelectUnit: (unitId: string | null) => void;
  onHoverUnit: (unitId: string | null) => void;
  onHighlightProvinces: (provinces: string[]) => void;
  onStageOrder: (order: Order) => void;
  onRemoveOrder?: (unitId: string) => void;
  handleOrderTypeChange: (unit: Unit, newType: OrderType) => void;
  /** Whether to show per-card Revert buttons for staged items (default true). */
  showRevert?: boolean;
  /** Disables clicking, focusing, and editing while keeping the exact same cards. */
  inert?: boolean;
  issuesByUnit?: Record<string, ValidationIssue[]>;
  simulationResult?: SimulationResult | null;
  simActive?: boolean;
}

/** Renders the filtered nation-grouped unit/build cards inside SuggestionDraftSidebar. */
export const SuggestionDraftList: React.FC<SuggestionDraftListProps> = ({
  groups,
  stagedById,
  provinces,
  units,
  unitsByProv,
  boardOrders,
  ownership,
  builds,
  retreats,
  unitOptions,
  selectedUnitId,
  hoveredUnitId,
  isAdjustmentPhase,
  isRetreatPhase,
  compactOrders,
  unitMark,
  isSheet,
  onSelectUnit,
  onHoverUnit,
  onHighlightProvinces,
  onStageOrder,
  onRemoveOrder,
  handleOrderTypeChange,
  showRevert = true,
  inert = false,
  issuesByUnit,
  simulationResult = null,
  simActive = false,
}) => (
  <div
    className={historyStyles.historySection}
    data-testid="suggestion-orders-section"
    inert={inert || undefined}
  >
    {groups.map((group) => {
      const groupMeta = getPowerMeta(group.power);
      const buildCount = builds?.[group.power]?.count ?? 0;
      const settled = disbandsSettled(group.power, builds, boardOrders);
      return (
        <section
          key={group.power}
          className={styles.nationGroup}
          data-testid={`suggested-orders-${group.power}`}
          data-power={group.power}
          style={{ '--group-color': groupMeta.color } as React.CSSProperties}
        >
          <header
            className={styles.nationHeader}
            data-compact={compactOrders ? 'true' : undefined}
          >
            <PowerFlag
              power={group.power}
              width={compactOrders ? 19 : 22}
              height={compactOrders ? 13 : 15}
            />
            <span>{groupMeta.shortName}</span>
          </header>
          <div className={styles.nationCards}>
            {group.items.map((item) => {
              const summary = formatOrderSummary(
                item.order,
                provinces,
                unitsByProv,
              );
              const isStaged = showRevert && stagedById.has(item.id);
              const revertLabel = `Revert ${summary.fullSymbolic}`;
              const onRevert =
                isStaged && onRemoveOrder
                  ? () => onRemoveOrder(item.id)
                  : undefined;

              if (item.kind === 'build') {
                return (
                  <div key={item.id} data-testid="suggested-order">
                    <BuildSlotCard
                      homeProv={item.homeProv}
                      buildOrder={item.order}
                      pInfo={provinces[item.homeProv]}
                      activePower={group.power}
                      isSelected={selectedUnitId === item.id}
                      provinces={provinces}
                      unitMark={unitMark}
                      compact={compactOrders}
                      onSelectUnit={onSelectUnit}
                      onHoverUnit={onHoverUnit}
                      onHighlightProvinces={onHighlightProvinces}
                      onUpdateOrder={onStageOrder}
                      onRemove={onRevert}
                      removeLabel={revertLabel}
                    />
                  </div>
                );
              }

              const { unit, order } = item;
              const uOpts = unitOptions ? (unitOptions[unit.id] ?? null) : null;
              const isSelected = unit.id === selectedUnitId;
              const unitIssues =
                isSelected && isOrderIncomplete(order, provinces)
                  ? []
                  : (issuesByUnit?.[unit.id] ?? []);
              const hasError = unitIssues.some((i) => i.severity === 'error');
              const hasWarn = unitIssues.some((i) => i.severity === 'warning');
              const simRes = simActive
                ? simulationResult?.resolutions[unit.id]
                : null;

              return (
                <div key={item.id} data-testid="suggested-order">
                  <UnitMacroCard
                    unit={unit}
                    order={order}
                    powerMeta={groupMeta}
                    provinces={provinces}
                    units={units}
                    unitsByProv={unitsByProv}
                    orders={boardOrders}
                    ownership={ownership}
                    reachable={getReachableDestinations(unit, provinces, uOpts)}
                    validRetreats={
                      unit.is_dislodged
                        ? getValidRetreatDestinations(
                            unit,
                            retreats,
                            provinces,
                            uOpts,
                          )
                        : []
                    }
                    unitOptions={uOpts}
                    summary={summary}
                    unitIssues={unitIssues}
                    simRes={simRes}
                    isSelected={isSelected}
                    isHovered={unit.id === hoveredUnitId}
                    hasError={hasError}
                    hasWarn={hasWarn}
                    isDisbanding={order.order_type === 'DISBAND'}
                    isRetreatPhase={isRetreatPhase}
                    isAdjustmentPhase={isAdjustmentPhase}
                    buildCount={buildCount}
                    disbandsSettled={settled}
                    compact={compactOrders}
                    unitMark={unitMark}
                    useNativeSelect={isSheet}
                    selectOnOrderTypeChange={!isSheet}
                    onSelectUnit={onSelectUnit}
                    onHoverUnit={onHoverUnit}
                    onHighlightProvinces={onHighlightProvinces}
                    onUpdateOrder={onStageOrder}
                    handleOrderTypeChange={handleOrderTypeChange}
                    onRemove={onRevert}
                    removeLabel={revertLabel}
                  />
                </div>
              );
            })}
          </div>
        </section>
      );
    })}
  </div>
);
