import { Lightbulb, RotateCcw, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import type {
  Order,
  Power,
  ProvinceInfo,
  Unit,
  UnitMoveOptions,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import type { CameraPosition } from '../../utils/displayPrefs';
import { isOrderIncomplete } from '../../utils/orderHelpers';
import type { SheetSnap } from '../../utils/sheetHelpers';
import type { BoardUnitMark } from '../../utils/themePieces';
import macroStyles from '../MacroSidebar.module.css';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { SidebarBody } from '../ui/SidebarBody';
import chromeStyles from '../ui/SidebarChrome.module.css';
import { SidebarCornerToggle } from '../ui/SidebarCornerToggle';
import { MobilePressToggle } from './MobilePressToggle';
import powerHeaderStyles from './PowerHeader.module.css';
import { SidebarModeHeader } from './SidebarModeHeader';
import { SuggestionDraftFilters } from './SuggestionDraftFilters';
import { SuggestionDraftFooter } from './SuggestionDraftFooter';
import { SuggestionDraftList } from './SuggestionDraftList';
import styles from './SuggestionDraftSidebar.module.css';
import unitOrderListStyles from './UnitOrderList.module.css';
import { useDraftOrderControls } from './useDraftOrderControls';

export interface SuggestionDraftSidebarData {
  /** e.g. "your suggestion to Germany" or "France's suggestion". */
  label: string;
  /** "Viewing" while unmodified from a message; "Writing" once edited or started fresh. */
  headerPrefix?: 'Viewing' | 'Writing';
  /** False when loaded from a message with no changes made yet. */
  hasChanges?: boolean;
  /** Powers whose units/build slots can be suggested in this thread. */
  editablePowers: Power[];
  /** The staged orders (valid for the current turn/phase). */
  orders: Order[];
  /** Full order map for the suggestion board (staged orders + holds). */
  boardOrders: Record<string, Order>;
  onStageOrder: (order: Order) => void;
  onRemoveOrder: (unitId: string) => void;
  onDiscard: () => void;
  onSend?: () => Promise<void>;
  /** When viewing received orders for the player's own seat, adopts them into the live match. */
  onAcceptOrders?: () => Promise<string | null>;
  /** Records a decline card in the suggestion's press thread before closing. */
  onDeclineOrders?: () => Promise<void>;
  /** True when editing an existing received suggestion (renders "Send counter-suggestion"). */
  isCounterSuggestion?: boolean;
  /** True when editing your own previously sent suggestion (renders "Send updated suggestion"). */
  isOwnSuggestionUpdate?: boolean;
  /** Reverts all modified orders back to the original received suggestion. */
  onRevertDraft?: () => void;
  /** True for one-way incoming anonymous suggestions shown read-only in the sidebar. */
  readOnly?: boolean;
}

export interface SuggestionDraftSidebarProps {
  variant: 'panel' | 'sheet';
  sheetSnap: SheetSnap;
  onSheetSnapChange?: (snap: SheetSnap) => void;
  onToggleCollapse?: () => void;
  cameraPosition?: CameraPosition;
  provinces: Record<string, ProvinceInfo>;
  units: Unit[];
  ownership?: Record<string, Power>;
  builds?: Record<Power, { count: number; homes: string[] }> | null;
  retreats?: Record<Power, Record<string, string[]>> | null;
  unitOptions?: Record<string, UnitMoveOptions> | null;
  selectedUnitId: string | null;
  hoveredUnitId: string | null;
  isAdjustmentPhase: boolean;
  isRetreatPhase: boolean;
  compactOrders?: boolean;
  unitMark?: BoardUnitMark;
  onSelectUnit: (unitId: string | null) => void;
  onHoverUnit: (unitId: string | null) => void;
  onHighlightProvinces: (provinces: string[]) => void;
  draft: SuggestionDraftSidebarData;
  onOpenPress?: () => void;
  pressToggleRef?: React.Ref<HTMLButtonElement>;
}

/**
 * Repurposes the right sidebar (or phone bottom sheet) to display the move
 * suggestion being drafted from Press, always listing the units/build slots of
 * all suggested countries under nation headers with search and nation filters.
 */
export const SuggestionDraftSidebar: React.FC<SuggestionDraftSidebarProps> = ({
  variant,
  sheetSnap,
  onSheetSnapChange,
  onToggleCollapse,
  cameraPosition = 'top-left',
  provinces,
  units,
  ownership,
  builds = null,
  retreats = null,
  unitOptions = null,
  selectedUnitId,
  hoveredUnitId,
  isAdjustmentPhase,
  isRetreatPhase,
  compactOrders = false,
  unitMark = 'icons',
  onSelectUnit,
  onHoverUnit,
  onHighlightProvinces,
  draft,
  onOpenPress,
  pressToggleRef,
}) => {
  const {
    label,
    headerPrefix = 'Writing',
    hasChanges = true,
    editablePowers,
    orders,
    boardOrders,
    onStageOrder,
    onDiscard,
    onSend,
    onAcceptOrders,
    onDeclineOrders,
    isCounterSuggestion = false,
    isOwnSuggestionUpdate = false,
    onRevertDraft,
    readOnly = false,
  } = draft;
  const isSheet = variant === 'sheet';
  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  const handleAcceptOrders = async () => {
    if (!onAcceptOrders || accepting) return;
    setAccepting(true);
    setAcceptError(null);
    const error = await onAcceptOrders();
    setAccepting(false);
    if (error) {
      setAcceptError(error);
      return;
    }
    onDiscard();
  };

  const handleDeclineOrders = async () => {
    if (accepting) return;
    setAccepting(true);
    try {
      if (onDeclineOrders) await onDeclineOrders();
    } finally {
      setAccepting(false);
      onDiscard();
    }
  };

  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const {
    searchQuery,
    setSearchQuery,
    selectedPowers,
    setSelectedPowers,
    unitsByProv,
    hasActiveFilters,
    clearAllFilters,
    handleOrderTypeChange,
    stagedById,
    availablePowers,
    allGroups,
    filteredGroups,
  } = useDraftOrderControls({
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
    onOrderReady: onStageOrder,
  });

  const hasIncomplete = orders.some((o) => isOrderIncomplete(o, provinces));
  const canSend =
    !readOnly &&
    Boolean(onSend) &&
    !sending &&
    hasChanges &&
    orders.length > 0 &&
    !hasIncomplete;

  const handleSend = async () => {
    if (!onSend || !canSend) return;
    setSending(true);
    setSendError(null);
    try {
      await onSend();
    } catch (ex) {
      setSendError(
        ex instanceof Error ? ex.message : 'The suggestion could not be sent.',
      );
    } finally {
      setSending(false);
    }
  };

  const sendLabel = isOwnSuggestionUpdate
    ? 'Send updated suggestion'
    : isCounterSuggestion
      ? 'Send counter-suggestion'
      : 'Send suggestion';
  const responseFooter = (
    <SuggestionDraftFooter
      readOnly={readOnly}
      hasChanges={hasChanges}
      orderCount={orders.length}
      hasIncomplete={hasIncomplete}
      canSend={canSend}
      sending={sending}
      sendLabel={sendLabel}
      accepting={accepting}
      acceptError={acceptError}
      onSend={onSend ? handleSend : undefined}
      onAcceptOrders={onAcceptOrders ? handleAcceptOrders : undefined}
      onDeclineOrders={onDeclineOrders ? handleDeclineOrders : undefined}
      onDiscard={onDiscard}
    />
  );

  const headerActions = (
    <>
      {(isCounterSuggestion || isOwnSuggestionUpdate) &&
        hasChanges &&
        onRevertDraft && (
          <Button
            variant="ghost"
            className={styles.discardBtn}
            data-testid="press-suggestion-revert"
            aria-label="Revert to original suggestion"
            title="Revert to original suggestion"
            onClick={onRevertDraft}
          >
            <RotateCcw size={13} aria-hidden="true" />
          </Button>
        )}
      <Button
        variant="ghost"
        className={styles.discardBtn}
        data-testid="press-suggestion-discard"
        aria-label="Close suggestion"
        title="Close suggestion"
        onClick={onDiscard}
      >
        <X size={13} aria-hidden="true" />
      </Button>
    </>
  );

  const filterSection = (
    <SuggestionDraftFilters
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      availablePowers={availablePowers}
      selectedPowers={selectedPowers}
      onSelectPowers={setSelectedPowers}
    />
  );

  const draftBody = (
    <div
      className={cx(
        macroStyles.macroUnitsScrollArea,
        scrollbarStyles.thin,
        styles.draftScrollArea,
      )}
      data-testid="press-suggestion-draft"
    >
      {allGroups.length === 0 ? (
        <p className={styles.draftHint}>
          No eligible units or build slots to suggest orders for this phase.
        </p>
      ) : filteredGroups.length === 0 && hasActiveFilters ? (
        <div
          className={unitOrderListStyles.unitFilterEmpty}
          data-testid="suggestion-filter-empty"
        >
          <span>No units match your filter.</span>
          <Button
            variant="ghost"
            className={unitOrderListStyles.unitFilterResetBtn}
            data-testid="suggestion-filter-reset"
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
          boardOrders={boardOrders}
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
          onStageOrder={onStageOrder}
          showRevert={false}
          handleOrderTypeChange={handleOrderTypeChange}
          inert={readOnly}
        />
      )}
    </div>
  );

  if (variant === 'sheet') {
    return (
      <BottomSheet
        snap={sheetSnap}
        onSnapChange={(snap) => onSheetSnapChange?.(snap)}
        label="Suggested Orders"
        testId="macro-sidebar"
        peek={
          <div
            className={cx(macroStyles.macroSheetPeek, styles.draftSheetPeek)}
          >
            <div className={styles.draftSheetHeaderRow}>
              <div className={styles.draftSheetTitle}>
                <Lightbulb
                  size={15}
                  className={styles.draftIcon}
                  aria-hidden="true"
                />
                <span className={styles.draftSheetLabel}>
                  {headerPrefix} <strong>{label}</strong>
                  {' · '}
                  {orders.length} order{orders.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className={styles.draftSheetActions}>
                {headerActions}
                {onOpenPress && (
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
        <div className={styles.draftSheetFilters}>{filterSection}</div>
        {sendError && (
          <p className={styles.sendError} role="alert">
            {sendError}
          </p>
        )}
        {draftBody}
        {responseFooter}
      </BottomSheet>
    );
  }

  return (
    <aside
      className={cx(chromeStyles.sidebarShell, macroStyles.macroSidebar)}
      data-side="right"
      data-expanded="true"
      data-testid="macro-sidebar"
      aria-label="Suggested Orders"
    >
      {onToggleCollapse && cameraPosition !== 'top-right' && (
        <SidebarCornerToggle
          side="right"
          collapsed={false}
          onToggle={onToggleCollapse}
        />
      )}
      <SidebarBody>
        <SidebarModeHeader
          data-testid="suggestion-draft-header"
          icon={
            <Lightbulb
              size={13}
              className={powerHeaderStyles.historyLockIcon}
              aria-hidden="true"
            />
          }
          title={
            <span data-testid="suggestion-draft-context">
              {headerPrefix} <strong>{label}</strong>
            </span>
          }
          actions={<div className={styles.headerActions}>{headerActions}</div>}
        >
          {sendError && (
            <p className={styles.sendError} role="alert">
              {sendError}
            </p>
          )}
          {filterSection}
        </SidebarModeHeader>
        {draftBody}
        {responseFooter}
      </SidebarBody>
    </aside>
  );
};
