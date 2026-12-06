import { Eye, MessagesSquare, Play, Save } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import type { OrderPendingState } from '../../hooks/useMatchActions';
import { getAllPowers } from '../../map/mapPackStore';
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
import type { CameraPosition, UnitMark } from '../../utils/displayPrefs';
import { buildDefaultOrderForType } from '../../utils/orderBuilders';
import type { SheetSnap } from '../../utils/sheetHelpers';
import { turnLabel } from '../../utils/timerHelpers';
import macroStyles from '../MacroSidebar.module.css';
import {
  PressUnreadBadge,
  pressBadgeAnchor,
} from '../tools/press/PressUnreadBadge';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { SidebarBody } from '../ui/SidebarBody';
import chromeStyles from '../ui/SidebarChrome.module.css';
import { SidebarCornerToggle } from '../ui/SidebarCornerToggle';
import { Spinner } from '../ui/Spinner';
import styles from './HypotheticalSidebar.module.css';
import macroSheetStyles from './MacroSheet.module.css';
import powerHeaderStyles from './PowerHeader.module.css';
import { SuggestionDraftFilters } from './SuggestionDraftFilters';
import { SuggestionDraftList } from './SuggestionDraftList';
import { UnitListFilterBar, type UnitTypeFilter } from './UnitListFilterBar';
import unitOrderListStyles from './UnitOrderList.module.css';
import { usePanelCardScroll } from './usePanelCardScroll';
import { useSuggestionDraftGroups } from './useSuggestionDraftGroups';

export interface HypotheticalSidebarProps {
  variant: 'panel' | 'sheet';
  sheetSnap: SheetSnap;
  onSheetSnapChange?: (snap: SheetSnap) => void;
  onToggleCollapse?: () => void;
  cameraPosition?: CameraPosition;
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
  compactOrders?: boolean;
  unitMark?: UnitMark;
  onSelectUnit: (unitId: string | null) => void;
  onHoverUnit: (unitId: string | null) => void;
  onHighlightProvinces: (provinces: string[]) => void;
  onUpdateOrder: (order: Order) => void;
  onClearAllOrders?: () => void;
  onAdjudicateTurn: () => void;
  onToggleSandboxMode?: () => void;
  onSaveSandboxClick?: () => void;
  togglingSandbox?: boolean;
  orderPending?: OrderPendingState;
  onOpenPress?: () => void;
  pressToggleRef?: React.Ref<HTMLButtonElement>;
}

const EMPTY_ORDERS: Order[] = [];

/**
 * Repurposes the right sidebar (or phone bottom sheet) during Multiplayer
 * Hypothetical Mode to match the suggestion draft UI: nation chips, unit
 * search, nation-grouped live unit cards for all powers, and Resolve/Exit.
 */
export const HypotheticalSidebar: React.FC<HypotheticalSidebarProps> = ({
  variant,
  sheetSnap,
  onSheetSnapChange,
  onToggleCollapse,
  cameraPosition = 'top-left',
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
  compactOrders = false,
  unitMark = 'icons',
  onSelectUnit,
  onHoverUnit,
  onHighlightProvinces,
  onUpdateOrder,
  onAdjudicateTurn,
  onToggleSandboxMode,
  onSaveSandboxClick,
  togglingSandbox = false,
  orderPending,
  onOpenPress,
  pressToggleRef,
}) => {
  const isSheet = variant === 'sheet';
  const panelScrollRef = usePanelCardScroll({
    enabled: !isSheet,
    selectedUnitId,
    activePower: '',
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPowers, setSelectedPowers] = useState<Power[]>([]);
  const [typeFilter, setTypeFilter] = useState<UnitTypeFilter>('ALL');

  const allPowers = useMemo(() => [...getAllPowers()], []);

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
    setTypeFilter('ALL');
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
      showFilterHeader
      hypothetical
      hideSearch
    />
  );

  const saveButton = onSaveSandboxClick ? (
    <Button
      variant="secondary"
      className={styles.saveBtn}
      data-testid="btn-save-sandbox"
      onClick={onSaveSandboxClick}
      title="Save this hypothetical board as a Saved Sandbox"
    >
      <Save size={11} aria-hidden="true" />
      <span>Save</span>
    </Button>
  ) : null;

  const exitButton = onToggleSandboxMode ? (
    <Button
      variant="confirm"
      className={styles.exitBtn}
      data-testid="hypothetical-exit-btn"
      disabled={togglingSandbox}
      onClick={onToggleSandboxMode}
      title="Exit Hypothetical Mode and restore the real match"
    >
      {togglingSandbox && <Spinner size={11} />}
      <span>{togglingSandbox ? 'Exiting…' : 'Exit'}</span>
    </Button>
  ) : null;

  const adjudicating = Boolean(orderPending?.adjudicating);
  const resolveButton = (
    <Button
      variant="confirm"
      className={styles.resolveBtn}
      data-testid="btn-adjudicate-phase"
      disabled={adjudicating}
      onClick={onAdjudicateTurn}
    >
      {adjudicating ? (
        <Spinner size={12} />
      ) : (
        <Play size={12} aria-hidden="true" />
      )}
      <span>{adjudicating ? 'Resolving…' : 'Resolve Phase'}</span>
    </Button>
  );

  const bodyContent = (
    <div
      ref={isSheet ? undefined : panelScrollRef}
      className={cx(
        macroStyles.macroUnitsScrollArea,
        scrollbarStyles.thin,
        styles.hypotheticalScrollArea,
      )}
      data-testid="hypothetical-units-list"
    >
      {allGroups.length === 0 ? (
        <p className={styles.emptyHint}>
          No units or build slots to order in this phase.
        </p>
      ) : (
        <>
          <UnitListFilterBar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            typeFilter={typeFilter}
            onTypeFilterChange={setTypeFilter}
          />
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

  if (variant === 'sheet') {
    return (
      <BottomSheet
        snap={sheetSnap}
        onSnapChange={(snap) => onSheetSnapChange?.(snap)}
        label={`Testing ${turnTitle}`}
        testId="macro-sidebar"
        peek={
          <div className={cx(macroStyles.macroSheetPeek, styles.sheetPeek)}>
            <div className={styles.sheetHeaderRow}>
              <div className={styles.sheetTitle}>
                <Eye
                  size={15}
                  className={styles.hypotheticalIcon}
                  aria-hidden="true"
                />
                <span className={styles.sheetLabel}>
                  Testing <strong>{turnTitle}</strong>
                </span>
              </div>
              <div className={styles.sheetActions}>
                {saveButton}
                {exitButton}
                {resolveButton}
                {onOpenPress && (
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
        <div className={styles.sheetFilters}>{filterSection}</div>
        {bodyContent}
      </BottomSheet>
    );
  }

  return (
    <aside
      className={cx(chromeStyles.sidebarShell, macroStyles.macroSidebar)}
      data-side="right"
      data-expanded="true"
      data-testid="macro-sidebar"
      aria-label="Hypothetical Mode Orders"
    >
      {onToggleCollapse &&
        cameraPosition !== 'top-right' &&
        cameraPosition !== 'bottom-right' && (
          <SidebarCornerToggle
            side="right"
            collapsed={false}
            onToggle={onToggleCollapse}
          />
        )}
      <SidebarBody>
        <div
          className={cx(
            powerHeaderStyles.historyLockBar,
            styles.hypotheticalBar,
          )}
          data-testid="hypothetical-header"
          data-hypothetical="true"
        >
          <div className={powerHeaderStyles.historyLockMainRow}>
            <Eye
              size={13}
              className={styles.hypotheticalIcon}
              aria-hidden="true"
            />
            <span className={styles.hypotheticalLabel}>
              Testing <strong>{turnTitle}</strong>
            </span>
            <div className={styles.headerActions}>
              {saveButton}
              {exitButton}
            </div>
          </div>
          {filterSection}
        </div>
        {bodyContent}
        <div className={styles.footerRow}>{resolveButton}</div>
      </SidebarBody>
    </aside>
  );
};
