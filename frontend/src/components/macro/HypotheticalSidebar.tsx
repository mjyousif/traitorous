import { Eye, FlaskConical, Play, RotateCcw, Save } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import type { OrderPendingState } from '../../hooks/useMatchActions';
import { usePowersInPlay } from '../../hooks/usePowersInPlay';
import type {
  Order,
  Power,
  ProvinceInfo,
  Unit,
  UnitMoveOptions,
  ValidationIssue,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { indexIssuesByUnit } from '../../utils/orderProgress';
import type { SheetSnap } from '../../utils/sheetHelpers';
import type { BoardUnitMark } from '../../utils/themePieces';
import { turnLabel } from '../../utils/timerHelpers';
import macroStyles from '../MacroSidebar.module.css';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { SidebarBody } from '../ui/SidebarBody';
import { Spinner } from '../ui/Spinner';
import styles from './HypotheticalSidebar.module.css';
import { MobilePressToggle } from './MobilePressToggle';
import { SidebarExitButton, SidebarModeHeader } from './SidebarModeHeader';
import { SuggestionDraftFilters } from './SuggestionDraftFilters';
import { SuggestionDraftList } from './SuggestionDraftList';
import unitOrderListStyles from './UnitOrderList.module.css';
import { useDraftOrderControls } from './useDraftOrderControls';
import { usePanelCardScroll } from './usePanelCardScroll';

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
  exitRef?: React.Ref<HTMLButtonElement>;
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
  exitRef,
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
  const allPowers = usePowersInPlay();

  const issuesByUnit = useMemo(() => indexIssuesByUnit(issues), [issues]);

  const {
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
    stagedById,
    availablePowers,
    allGroups,
    filteredGroups,
  } = useDraftOrderControls({
    editablePowers: allPowers,
    orders: EMPTY_ORDERS,
    boardOrders: orders,
    units,
    provinces,
    builds,
    retreats,
    unitOptions,
    isAdjustmentPhase,
    isRetreatPhase,
    onOrderReady: onUpdateOrder,
    includeUnitTypeFilter: true,
  });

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
        ref={exitRef}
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
  const resolveText = isHypothetical
    ? adjudicating
      ? 'Simulating…'
      : 'Simulate Phase'
    : adjudicating
      ? 'Resolving…'
      : 'Resolve Phase';
  const resolveButton = (
    <Button
      variant="primary"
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
      <span>{gameOver ? 'Game Over' : resolveText}</span>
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
      ) : filteredGroups.length === 0 && hasActiveFilters ? (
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
                  <MobilePressToggle
                    buttonRef={pressToggleRef}
                    onClick={onOpenPress}
                  />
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
