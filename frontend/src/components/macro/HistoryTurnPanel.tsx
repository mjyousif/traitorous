import { LayoutList, Rows3 } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { useMatchRules } from '../../hooks/useMatchRules';
import type { Power, ProvinceInfo, TurnRecord } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import type { CameraPosition } from '../../utils/displayPrefs';
import type { HistoryActionType } from '../../utils/historyHelpers';
import { availableHistoryFilters } from '../../utils/historyTurnFilters';
import {
  buildHistoryTurnLog,
  type HistoryPhaseKind,
  type HistoryTurnLog,
} from '../../utils/historyTurnLog';
import type { SheetSnap } from '../../utils/sheetHelpers';
import type { BoardUnitMark } from '../../utils/themePieces';
import macroStyles from '../MacroSidebar.module.css';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { SidebarBody } from '../ui/SidebarBody';
import chromeStyles from '../ui/SidebarChrome.module.css';
import { SidebarCornerToggle } from '../ui/SidebarCornerToggle';
import { HistoryOwnershipSection } from './HistoryOwnershipSection';
import {
  HistoryPeekSelection,
  resolvePinnedHistorySelection,
} from './HistoryPeekSelection';
import { HistoryPowerGroup } from './HistoryPowerGroup';
import styles from './HistoryTurnPanel.module.css';
import { HistoryFilterSection, HistoryLockBar } from './PowerHeader';
import unitOrderListStyles from './UnitOrderList.module.css';

export interface HistoryHighlightFocus {
  id: string;
  unitId: string | null;
  provinces: string[];
}

export interface HistoryTurnPanelProps {
  variant: 'panel' | 'sheet';
  sheetSnap?: SheetSnap;
  onSheetSnapChange?: (snap: SheetSnap) => void;
  onToggleCollapse?: () => void;
  cameraPosition?: CameraPosition;
  historyTurn: TurnRecord;
  historyLabel: string;
  historyIsAdmin?: boolean;
  historyPowers?: readonly Power[];
  historyActions?: readonly HistoryActionType[];
  unitMark?: BoardUnitMark;
  provinces: Record<string, ProvinceInfo>;
  selectedOrderId?: string | null;
  compactOrders?: boolean;
  onToggleCompactOrders?: () => void;
  onSelectHistoryPowers?: (powers: Power[]) => void;
  onSelectHistoryActions?: (actions: HistoryActionType[]) => void;
  onClearSearch?: () => void;
  onHoverOrder?: (focus: HistoryHighlightFocus | null) => void;
  onTogglePinOrder?: (focus: HistoryHighlightFocus) => void;
  onReturnToLive?: () => void;
  onRewindToTurn?: () => void;
  rewindingTurn?: boolean;
}

function emptyLabel(phaseKind: HistoryPhaseKind, filtered: boolean): string {
  const subject =
    phaseKind === 'Adjustments'
      ? 'builds or disbands'
      : phaseKind === 'Retreats'
        ? 'retreats or disbands'
        : phaseKind === 'Admin'
          ? 'board edits'
          : 'orders';
  return filtered
    ? `No ${subject} match the selected filters on this turn.`
    : `No ${subject} recorded on this turn.`;
}

function ordersSectionHeading(phaseKind: HistoryPhaseKind): string {
  if (phaseKind === 'Adjustments') return 'Adjustments by Nation';
  if (phaseKind === 'Retreats') return 'Retreats by Nation';
  if (phaseKind === 'Admin') return 'Unit Edits by Nation';
  return 'Orders by Nation';
}

// Compact mode toggle will move into Display Settings in a separate branch.
const SHOW_COMPACT_TOGGLE = false;

const HistoryOrdersContent: React.FC<{
  log: HistoryTurnLog;
  filtered: boolean;
  unitMark: BoardUnitMark;
  selectedOrderId: string | null;
  compact: boolean;
  densityToggle: React.ReactNode;
  onSelectHistoryPowers?: (powers: Power[]) => void;
  onSelectHistoryActions?: (actions: HistoryActionType[]) => void;
  onClearSearch?: () => void;
  onHoverOrder?: (focus: HistoryHighlightFocus | null) => void;
  onTogglePinOrder?: (focus: HistoryHighlightFocus) => void;
  onReturnToLive?: () => void;
  onRewindToTurn?: () => void;
  rewindingTurn?: boolean;
}> = ({
  log,
  filtered,
  unitMark,
  selectedOrderId,
  compact,
  densityToggle,
  onSelectHistoryPowers,
  onSelectHistoryActions,
  onClearSearch,
  onHoverOrder,
  onTogglePinOrder,
}) => {
  if (log.totalCount === 0) {
    return (
      <div className={styles.historyEmptyState} data-testid="history-empty">
        <span>{emptyLabel(log.phaseKind, filtered)}</span>
        {filtered &&
          (onSelectHistoryPowers ||
            onSelectHistoryActions ||
            onClearSearch) && (
            <Button
              variant="secondary"
              size="sm"
              className={styles.historyFilterClear}
              data-testid="history-empty-clear-filter"
              onClick={() => {
                onSelectHistoryPowers?.([]);
                onSelectHistoryActions?.([]);
                onClearSearch?.();
              }}
            >
              Show all
            </Button>
          )}
      </div>
    );
  }

  return (
    <>
      <HistoryOwnershipSection
        ownershipChanges={log.ownershipChanges}
        phaseKind={log.phaseKind}
        selectedOrderId={selectedOrderId}
        compact={compact}
        densityToggle={densityToggle}
        onHoverOrder={onHoverOrder}
        onTogglePinOrder={onTogglePinOrder}
      />

      {log.groups.length > 0 &&
        (() => {
          const groupsContent = log.groups.map((group) => (
            <HistoryPowerGroup
              key={group.power}
              group={group}
              unitMark={unitMark}
              selectedOrderId={selectedOrderId}
              compact={compact}
              onHoverOrder={onHoverOrder}
              onTogglePinOrder={onTogglePinOrder}
            />
          ));

          if (log.ownershipChanges.length > 0) {
            return (
              <div data-testid="history-orders-section">
                <CollapsibleSection
                  title={ordersSectionHeading(log.phaseKind)}
                  collapsible={false}
                  className={styles.historyCollapsibleSection}
                  headerClassName={styles.historySectionHeader}
                  contentClassName={styles.historySection}
                >
                  {groupsContent}
                </CollapsibleSection>
              </div>
            );
          }

          return (
            <div
              className={cx(
                styles.historySection,
                styles.historySectionUnheaded,
              )}
              data-testid="history-orders-section"
            >
              {densityToggle}
              {groupsContent}
            </div>
          );
        })()}

      {log.adminNotes.length > 0 && (
        <section
          className={styles.historyPowerGroup}
          data-testid="history-admin-notes"
          data-admin="true"
        >
          <header className={styles.historyPowerHeader}>
            <div className={styles.historyPowerTitle}>
              <span>Admin Notes</span>
            </div>
          </header>
          <div className={styles.historyEntries}>
            {log.adminNotes.map((note) => (
              <div key={note} className={styles.historyEntryRow}>
                <div className={styles.historyEntryDetail}>{note}</div>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
};

/**
 * Right-sidebar view when inspecting a resolved past turn: displays a single unified top bar
 * over the list of movements, retreats, winter adjustments, or admin board edits filtered to any
 * selected nations, with hover and click map highlighting.
 */
export const HistoryTurnPanel: React.FC<HistoryTurnPanelProps> = ({
  variant,
  sheetSnap = 'peek',
  onSheetSnapChange,
  onToggleCollapse,
  cameraPosition = 'top-left',
  historyTurn,
  historyLabel,
  historyIsAdmin = false,
  historyPowers = [],
  historyActions = [],
  unitMark = 'icons',
  provinces,
  selectedOrderId = null,
  compactOrders = false,
  onToggleCompactOrders,
  onSelectHistoryPowers,
  onSelectHistoryActions,
  onHoverOrder,
  onTogglePinOrder,
  onReturnToLive,
  onRewindToTurn,
  rewindingTurn = false,
}) => {
  const isSheet = variant === 'sheet';
  const compact = !isSheet && compactOrders;
  const [searchQuery, setSearchQuery] = useState('');
  const availableFilters = useMemo(
    () => availableHistoryFilters(historyTurn, provinces),
    [historyTurn, provinces],
  );
  const { inactive } = useMatchRules();
  const rawLog = useMemo(
    () =>
      buildHistoryTurnLog(
        historyTurn,
        provinces,
        historyPowers,
        historyActions,
        inactive,
      ),
    [historyTurn, provinces, historyPowers, historyActions, inactive],
  );
  const trimmedSearch = searchQuery.trim().toLowerCase();
  const log = useMemo<HistoryTurnLog>(() => {
    if (!trimmedSearch) return rawLog;
    const groups = rawLog.groups
      .map((g) => ({
        ...g,
        entries: g.entries.filter(
          (entry) =>
            entry.locationLabel.toLowerCase().includes(trimmedSearch) ||
            entry.detail.toLowerCase().includes(trimmedSearch) ||
            entry.highlightProvinces.some((p) =>
              p.toLowerCase().includes(trimmedSearch),
            ),
        ),
      }))
      .filter((g) => g.entries.length > 0);
    const groupCount = groups.reduce((sum, g) => sum + g.entries.length, 0);
    return {
      ...rawLog,
      groups,
      totalCount:
        groupCount + rawLog.ownershipChanges.length + rawLog.adminNotes.length,
    };
  }, [rawLog, trimmedSearch]);
  const filtered =
    historyPowers.length > 0 ||
    trimmedSearch.length > 0 ||
    ((log.phaseKind === 'Movement' || log.phaseKind === 'Adjustments') &&
      historyActions.length > 0);
  const densityToggle =
    SHOW_COMPACT_TOGGLE && !isSheet && onToggleCompactOrders ? (
      <button
        type="button"
        data-testid="btn-toggle-compact-orders"
        className={unitOrderListStyles.macroDensityToggle}
        aria-pressed={compactOrders}
        onClick={onToggleCompactOrders}
        title={
          compactOrders
            ? 'Switch to detailed past-turn entries'
            : 'Switch to compact one-line entries'
        }
      >
        {compactOrders ? <Rows3 size={12} /> : <LayoutList size={12} />}
        <span>{compactOrders ? 'Detailed' : 'Compact'}</span>
      </button>
    ) : null;

  if (isSheet) {
    const {
      selectedOrder,
      selectedOwnership,
      clearFocus: clearSelectedFocus,
    } = resolvePinnedHistorySelection(log, selectedOrderId);
    const handleSheetTogglePin = (focus: HistoryHighlightFocus) => {
      const pinningNew = selectedOrderId !== focus.id;
      onTogglePinOrder?.(focus);
      if (pinningNew) onSheetSnapChange?.('peek');
    };

    return (
      <BottomSheet
        snap={sheetSnap}
        onSnapChange={(snap) => onSheetSnapChange?.(snap)}
        label="Turn Log"
        testId="macro-sidebar"
        peek={
          <div
            className={macroStyles.macroSheetPeek}
            data-testid="macro-sheet-peek"
            data-history-view="true"
          >
            <HistoryLockBar
              historyLabel={historyLabel}
              historyIsAdmin={historyIsAdmin}
              historyIsHypothetical={Boolean(historyTurn.hypothetical)}
              onReturnToLive={onReturnToLive}
              onRewindToTurn={onRewindToTurn}
              rewindingTurn={rewindingTurn}
            />
            <HistoryPeekSelection
              selectedOrder={selectedOrder}
              selectedOwnership={selectedOwnership}
              onExpand={() => onSheetSnapChange?.('half')}
              onClear={() => {
                if (clearSelectedFocus) onTogglePinOrder?.(clearSelectedFocus);
              }}
            />
          </div>
        }
      >
        <div
          className={styles.historySheetBodyList}
          data-testid="history-orders-list"
        >
          <HistoryFilterSection
            historyPhase={historyTurn.phase}
            historySeason={historyTurn.season}
            historyIsAdmin={historyIsAdmin}
            historyIsHypothetical={Boolean(historyTurn.hypothetical)}
            historyPowers={historyPowers}
            historyActions={historyActions}
            availableHistoryPowers={availableFilters.powers}
            availableHistoryActions={availableFilters.actions}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onSelectHistoryPowers={(next) => onSelectHistoryPowers?.(next)}
            onSelectHistoryActions={(next) => onSelectHistoryActions?.(next)}
          />
          <HistoryOrdersContent
            log={log}
            filtered={filtered}
            unitMark={unitMark}
            selectedOrderId={selectedOrderId}
            compact={false}
            densityToggle={null}
            onSelectHistoryPowers={onSelectHistoryPowers}
            onSelectHistoryActions={onSelectHistoryActions}
            onClearSearch={() => setSearchQuery('')}
            onHoverOrder={onHoverOrder}
            onTogglePinOrder={handleSheetTogglePin}
          />
        </div>
      </BottomSheet>
    );
  }

  return (
    <aside
      className={cx(chromeStyles.sidebarShell, macroStyles.macroSidebar)}
      data-side="right"
      data-expanded="true"
      data-testid="macro-sidebar"
      data-history-view="true"
      aria-label="Past Turn Log"
    >
      {onToggleCollapse && cameraPosition !== 'top-right' && (
        <SidebarCornerToggle
          side="right"
          collapsed={false}
          onToggle={onToggleCollapse}
          title="Collapse Turn Log"
        />
      )}
      <SidebarBody>
        <div
          className={cx(styles.historyScrollPanel, scrollbarStyles.thin)}
          data-testid="history-panel-scroll"
        >
          <HistoryLockBar
            historyLabel={historyLabel}
            historyPhase={historyTurn.phase}
            historySeason={historyTurn.season}
            historyIsAdmin={historyIsAdmin}
            historyIsHypothetical={Boolean(historyTurn.hypothetical)}
            historyPowers={historyPowers}
            historyActions={historyActions}
            availableHistoryPowers={availableFilters.powers}
            availableHistoryActions={availableFilters.actions}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onSelectHistoryPowers={(next) => onSelectHistoryPowers?.(next)}
            onSelectHistoryActions={(next) => onSelectHistoryActions?.(next)}
            onReturnToLive={onReturnToLive}
            onRewindToTurn={onRewindToTurn}
            rewindingTurn={rewindingTurn}
          />

          <div
            className={styles.historyOrdersBody}
            data-testid="history-orders-list"
          >
            <HistoryOrdersContent
              log={log}
              filtered={filtered}
              unitMark={unitMark}
              selectedOrderId={selectedOrderId}
              compact={compact}
              densityToggle={densityToggle}
              onSelectHistoryPowers={onSelectHistoryPowers}
              onSelectHistoryActions={onSelectHistoryActions}
              onClearSearch={() => setSearchQuery('')}
              onHoverOrder={onHoverOrder}
              onTogglePinOrder={onTogglePinOrder}
            />
          </div>
        </div>
      </SidebarBody>
    </aside>
  );
};
