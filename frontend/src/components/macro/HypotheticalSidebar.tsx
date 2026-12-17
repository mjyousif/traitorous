import {
  Eye,
  FlaskConical,
  MessagesSquare,
  Play,
  RotateCcw,
  Save,
} from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import type { OrderPendingState } from '../../hooks/useMatchActions';
import { usePowersInPlay } from '../../hooks/usePowersInPlay';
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
import { cx } from '../../utils/cx';
import { buildDefaultOrderForType } from '../../utils/orderBuilders';
import type { SheetSnap } from '../../utils/sheetHelpers';
import type { BoardUnitMark } from '../../utils/themePieces';
import { turnLabel } from '../../utils/timerHelpers';
import macroStyles from '../MacroSidebar.module.css';
import {
  PressUnreadBadge,
  pressBadgeAnchor,
} from '../tools/press/PressUnreadBadge';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { SidebarBody } from '../ui/SidebarBody';
import { Spinner } from '../ui/Spinner';
import styles from './HypotheticalSidebar.module.css';
import macroSheetStyles from './MacroSheet.module.css';
import { SidebarExitButton, SidebarModeHeader } from './SidebarModeHeader';
import {
  SuggestionDraftFilters,
  type UnitTypeChip,
} from './SuggestionDraftFilters';
import { SuggestionDraftList } from './SuggestionDraftList';
import type { UnitTypeFilter } from './UnitListFilterBar';
import unitOrderListStyles from './UnitOrderList.module.css';
import { usePanelCardScroll } from './usePanelCardScroll';
import { useSuggestionDraftGroups } from './useSuggestionDraftGroups';

export interface HypotheticalSidebarProps {
  variant: 'panel' | 'sheet';
  sheetSnap: SheetSnap;
  onSheetSnapChange?: (snap: SheetSnap) => void;
  provinces: Record<string, ProvinceInfo>;
  units: Unit[];
  orders: Record<string, Order>;
  ownership?: Record<string, Power>;
  builds?: Record<Power, { count: number; homes: string[] }> | null;
  retreats?: Record<Power, Record<string, string[]>> | null;
  unitOptions?: Record<string, UnitMoveOptions> | null;
  issues?: ValidationIssue[];
  simulationResult?: SimulationResult | null;
  showSimulationOverlay?: boolean;
  selectedUnitId: string | null;
  hoveredUnitId: string | null;
  isAdjustmentPhase: boolean;
  isRetreatPhase: boolean;
  season?: string;
  year?: number;
  phase?: string;
  isHypothetical?: boolean;
  gameOver?: boolean;
  compactOrders?: boolean;
  unitMark?: BoardUnitMark;
  onSelectUnit: (unitId: string | null) => void;
  onHoverUnit: (unitId: string | null) => void;
  onHighlightProvinces: (provinces: string[]) => void;
  onUpdateOrder: (order: Order) => void;
  onClearAllOrders?: () => void;
  onAdjudicateTurn: () => void;
  onToggleSandboxMode?: () => void;
  onSaveSandboxClick?: () => void;
  onResetSandbox?: () => void;
  resettingSandbox?: boolean;
  togglingSandbox?: boolean;
  orderPending?: OrderPendingState;
  onOpenPress?: () => void;
  pressToggleRef?: React.Ref<HTMLButtonElement>;
  /** Spring 1901 Openings button, built by MacroSidebar; absent off the first turn. */
  openingsButton?: React.ReactNode;
  /** The open openings list, shown in place of the unit cards. */
  openingsList?: React.ReactNode;
}

const EMPTY_ORDERS: Order[] = [];

/**
 * Repurposes the right sidebar (or phone bottom sheet) during Multiplayer
 * Hypothetical Mode and Saved Sandbox mode to match the suggestion draft UI:
 * nation chips, unit search, nation-grouped live unit cards for all powers,
 * and Resolve Phase.
 */
export const HypotheticalSidebar: React.FC<HypotheticalSidebarProps> = ({
  variant,
  sheetSnap,
  onSheetSnapChange,
  provinces,
  units,
  orders,
  ownership,
  builds = null,
  retreats = null,
  unitOptions = null,
  issues = [],
  simulationResult: _simulationResult = null,
  showSimulationOverlay: _showSimulationOverlay = false,
  selectedUnitId,
  hoveredUnitId,
  isAdjustmentPhase,
  isRetreatPhase,
  season = 'Spring',
  year = 1901,
  phase = 'Movement',
  isHypothetical = true,
  gameOver = false,
  compactOrders = false,
  unitMark = 'icons',
  onSelectUnit,
  onHoverUnit,
  onHighlightProvinces,
  onUpdateOrder,
  onAdjudicateTurn,
  onToggleSandboxMode,
  onSaveSandboxClick,
  onResetSandbox,
  resettingSandbox = false,
  togglingSandbox = false,
  orderPending,
  onOpenPress,
  pressToggleRef,
  openingsButton = null,
  openingsList = null,
}) => {
  const isSheet = variant === 'sheet';
  const panelScrollRef = usePanelCardScroll({
    enabled: !isSheet,
    selectedUnitId,
    activePower: '',
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPowers, setSelectedPowers] = useState<Power[]>([]);
  const [selectedUnitTypes, setSelectedUnitTypes] = useState<UnitTypeChip[]>(
    [],
  );
  const typeFilter: UnitTypeFilter =
    selectedUnitTypes.length === 1 ? selectedUnitTypes[0] : 'ALL';

  const allPowers = usePowersInPlay();

  const unitsByProv = useMemo(() => {
    const byProvince: Record<string, Unit> = {};
    for (const unit of units) {
      if (!unit.is_dislodged) byProvince[unit.province] = unit;
    }
    return byProvince;
  }, [units]);

  const issuesByUnit = useMemo(() => {
    const map: Record<string, ValidationIssue[]> = {};
    for (const iss of issues) {
      for (const uid of iss.unit_ids) {
        if (!map[uid]) map[uid] = [];
        map[uid].push(iss);
      }
    }
    return map;
  }, [issues]);

  const { stagedById, availablePowers, allGroups, filteredGroups } =
    useSuggestionDraftGroups({
      editablePowers: allPowers,
      orders: EMPTY_ORDERS,
      boardOrders: orders,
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
    setSelectedUnitTypes([]);
  };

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

  const turnTitle = turnLabel({ season, year, phase });

  const filterSection = (
    <SuggestionDraftFilters
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      availablePowers={availablePowers}
      selectedPowers={selectedPowers}
      onSelectPowers={setSelectedPowers}
      selectedUnitTypes={selectedUnitTypes}
      onSelectUnitTypes={setSelectedUnitTypes}
      showFilterHeader
      hypothetical={isHypothetical}
    />
  );

  const resetButton =
    isHypothetical && onResetSandbox ? (
      <IconButton
        tone="neutral"
        size="sm"
        data-testid="btn-reset-sandbox"
        disabled={resettingSandbox}
        onClick={onResetSandbox}
        aria-label={
          resettingSandbox
            ? 'Resetting hypothetical branch'
            : 'Reset hypothetical branch to live turn'
        }
        title="Reset hypothetical branch to live turn"
      >
        {resettingSandbox ? (
          <Spinner size={13} />
        ) : (
          <RotateCcw size={13} aria-hidden="true" />
        )}
      </IconButton>
    ) : null;

  const saveButton =
    isHypothetical && onSaveSandboxClick ? (
      <Button
        variant="secondary"
        className={styles.saveBtn}
        data-testid="btn-save-sandbox"
        onClick={onSaveSandboxClick}
        aria-label="Save this hypothetical board as a Saved Sandbox"
        title="Save this hypothetical board as a Saved Sandbox"
      >
        <Save size={13} aria-hidden="true" />
      </Button>
    ) : null;

  const exitButton =
    isHypothetical && onToggleSandboxMode ? (
      <SidebarExitButton
        tone="success"
        data-testid="hypothetical-exit-btn"
        disabled={togglingSandbox}
        onClick={onToggleSandboxMode}
        aria-label={
          togglingSandbox
            ? 'Exiting Hypothetical Mode'
            : 'Exit Hypothetical Mode'
        }
        title="Exit Hypothetical Mode and restore the real match"
        icon={togglingSandbox ? <Spinner size={13} /> : undefined}
      />
    ) : null;

  const adjudicating = Boolean(orderPending?.adjudicating);
  const resolveButton = (
    <Button
      variant="confirm"
      size="footer"
      className={isSheet ? styles.sheetResolveBtn : undefined}
      data-testid="btn-adjudicate-phase"
      disabled={gameOver || adjudicating}
      onClick={onAdjudicateTurn}
    >
      {adjudicating ? (
        <Spinner size={15} />
      ) : (
        <Play size={15} aria-hidden="true" />
      )}
      <span>
        {adjudicating ? 'Resolving…' : gameOver ? 'Game Over' : 'Resolve Phase'}
      </span>
    </Button>
  );

  const bodyContent = (
    <div
      className={cx(
        styles.hypotheticalScrollArea,
        isSheet && macroStyles.macroUnitsScrollArea,
        isSheet && scrollbarStyles.thin,
      )}
      data-testid="hypothetical-units-list"
    >
      {openingsList ? (
        openingsList
      ) : allGroups.length === 0 ? (
        <p className={styles.emptyHint}>
          No units or build slots to order in this phase.
        </p>
      ) : (
        <>
          {filteredGroups.length === 0 && hasActiveFilters ? (
            <div
              className={unitOrderListStyles.unitFilterEmpty}
              data-testid="hypothetical-filter-empty"
            >
              <span>No units match your filter.</span>
              <Button
                variant="ghost"
                className={unitOrderListStyles.unitFilterResetBtn}
                data-testid="hypothetical-filter-reset"
                onClick={clearAllFilters}
              >
                Show all
              </Button>
            </div>
          ) : (
            <SuggestionDraftList
              groups={filteredGroups}
              stagedById={stagedById}
              provinces={provinces}
              units={units}
              unitsByProv={unitsByProv}
              boardOrders={orders}
              ownership={ownership}
              builds={builds}
              retreats={retreats}
              unitOptions={unitOptions}
              selectedUnitId={selectedUnitId}
              hoveredUnitId={hoveredUnitId}
              isAdjustmentPhase={isAdjustmentPhase}
              isRetreatPhase={isRetreatPhase}
              compactOrders={compactOrders}
              unitMark={unitMark}
              isSheet={isSheet}
              onSelectUnit={onSelectUnit}
              onHoverUnit={onHoverUnit}
              onHighlightProvinces={onHighlightProvinces}
              onStageOrder={onUpdateOrder}
              handleOrderTypeChange={handleOrderTypeChange}
              showRevert={false}
              issuesByUnit={issuesByUnit}
            />
          )}
        </>
      )}
    </div>
  );

  const modeWord = 'Testing';
  const ModeIcon = isHypothetical ? Eye : FlaskConical;

  if (variant === 'sheet') {
    return (
      <BottomSheet
        snap={sheetSnap}
        onSnapChange={(snap) => onSheetSnapChange?.(snap)}
        label={`${modeWord} ${turnTitle}`}
        testId="macro-sidebar"
        peek={
          <div className={cx(macroStyles.macroSheetPeek, styles.sheetPeek)}>
            <div className={styles.sheetHeaderRow}>
              <div className={styles.sheetTitle}>
                <ModeIcon
                  size={15}
                  className={
                    isHypothetical
                      ? styles.hypotheticalIcon
                      : styles.sandboxIcon
                  }
                  aria-hidden="true"
                />
                <span
                  className={cx(
                    styles.sheetLabel,
                    !isHypothetical && styles.sandboxSheetLabel,
                  )}
                >
                  {modeWord} <strong>{turnTitle}</strong>
                </span>
              </div>
              <div className={styles.sheetActions}>
                {openingsButton}
                {resetButton}
                {saveButton}
                {exitButton}
                {resolveButton}
                {isHypothetical && onOpenPress && (
                  <Button
                    ref={pressToggleRef}
                    variant="ghost"
                    data-testid="mobile-press-toggle"
                    className={cx(
                      macroSheetStyles.mobilePressBtn,
                      pressBadgeAnchor,
                    )}
                    onClick={onOpenPress}
                    aria-label="Open Press"
                  >
                    <MessagesSquare size={16} aria-hidden="true" />
                    <span>Press</span>
                    <PressUnreadBadge />
                  </Button>
                )}
              </div>
            </div>
          </div>
        }
      >
        <div
          className={
            isHypothetical ? styles.sheetFilters : styles.sandboxSheetFilters
          }
        >
          {filterSection}
        </div>
        {bodyContent}
      </BottomSheet>
    );
  }

  return (
    <SidebarBody>
      <div
        ref={panelScrollRef}
        className={cx(styles.hypotheticalScrollPanel, scrollbarStyles.thin)}
      >
        <SidebarModeHeader
          className={
            isHypothetical ? styles.hypotheticalBar : styles.sandboxBar
          }
          data-testid={
            isHypothetical ? 'hypothetical-header' : 'sandbox-header'
          }
          data-hypothetical={isHypothetical ? 'true' : undefined}
          icon={
            <ModeIcon
              size={13}
              className={
                isHypothetical ? styles.hypotheticalIcon : styles.sandboxIcon
              }
              aria-hidden="true"
            />
          }
          title={
            <>
              {modeWord} <strong>{turnTitle}</strong>
            </>
          }
          titleClassName={
            isHypothetical ? styles.hypotheticalLabel : styles.sandboxLabel
          }
          actions={
            (openingsButton || resetButton || saveButton || exitButton) && (
              <div className={styles.headerActions}>
                {openingsButton}
                {resetButton}
                {saveButton}
                {exitButton}
              </div>
            )
          }
        >
          {filterSection}
        </SidebarModeHeader>
        {bodyContent}
      </div>
      <div className={macroStyles.sidebarFooterActions}>{resolveButton}</div>
    </SidebarBody>
  );
};
