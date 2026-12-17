import { Filter, History, Pencil, X } from 'lucide-react';
import type React from 'react';
import type { Power } from '../../types/diplomacy';
import {
  ALL_ADJUSTMENT_ACTIONS,
  ALL_HISTORY_ACTIONS,
  type HistoryActionType,
} from '../../utils/historyHelpers';
import {
  ActionFilterChips,
  PowerFilterChips,
} from '../tools/TurnHistorySelector';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Spinner } from '../ui/Spinner';
import lockStyles from './HistoryLockBar.module.css';
import styles from './PowerHeader.module.css';
import { SidebarExitButton, SidebarModeHeader } from './SidebarModeHeader';
import suggestionStyles from './SuggestionDraftSidebar.module.css';
import { UnitSearchInput } from './UnitSearchInput';

function actionsForTurn(
  phase?: string,
  season?: string,
): readonly HistoryActionType[] | null {
  if (phase === 'Admin') return null;
  if (phase === 'Adjustments' || season === 'Winter') {
    return ALL_ADJUSTMENT_ACTIONS;
  }
  if (phase === 'Movement') {
    return ALL_HISTORY_ACTIONS;
  }
  return null;
}

/** Nation + phase-action filter block shared under "Viewing [turn]". */
export const HistoryFilterSection: React.FC<{
  historyPhase?: string;
  historySeason?: string;
  historyIsAdmin?: boolean;
  historyIsHypothetical?: boolean;
  historyPowers?: readonly Power[];
  historyActions?: readonly HistoryActionType[];
  availableHistoryPowers?: readonly Power[];
  availableHistoryActions?: readonly HistoryActionType[] | null;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  onSelectHistoryPowers: (powers: Power[]) => void;
  onSelectHistoryActions?: (actions: HistoryActionType[]) => void;
}> = ({
  historyPhase,
  historySeason,
  historyIsAdmin = false,
  historyIsHypothetical = false,
  historyPowers = [],
  historyActions = [],
  availableHistoryPowers,
  availableHistoryActions,
  searchQuery = '',
  onSearchChange,
  onSelectHistoryPowers,
  onSelectHistoryActions,
}) => {
  const availableActions =
    availableHistoryActions !== undefined
      ? availableHistoryActions
      : actionsForTurn(historyPhase, historySeason);
  const showSearch = Boolean(onSearchChange);
  const showNations =
    availableHistoryPowers === undefined || availableHistoryPowers.length > 0;
  const showActions =
    Boolean(onSelectHistoryActions) &&
    Boolean(availableActions && availableActions.length > 0);
  if (!showSearch && !showNations && !showActions) return null;
  return (
    <div
      className={styles.historyLockFilterSection}
      data-admin-phase={historyIsAdmin ? 'true' : undefined}
      data-hypothetical={historyIsHypothetical ? 'true' : undefined}
    >
      <div
        className={styles.historyLockFilterHeader}
        data-testid="history-lock-filter-header"
      >
        <Filter
          size={12}
          className={styles.historyLockFilterIcon}
          aria-hidden="true"
        />
        <span>Filters</span>
      </div>
      <div className={styles.historyLockFilterRows}>
        {onSearchChange && (
          <div className={suggestionStyles.searchRow}>
            <UnitSearchInput
              value={searchQuery}
              onChange={onSearchChange}
              inputTestId="history-search-input"
              clearTestId="history-search-clear"
              inputClassName={styles.historySearchInput}
            />
          </div>
        )}
        {showNations && (
          <div className={styles.historyLockFilterRow}>
            <span className={styles.historyLockFilterRowLabel}>Nations</span>
            <PowerFilterChips
              powers={historyPowers}
              availablePowers={availableHistoryPowers}
              disabled={false}
              showAllChip={false}
              onSelectPowers={onSelectHistoryPowers}
              className={styles.historyLockFilterChips}
              chipClassName={styles.historyLockFilterChip}
            />
            <IconButton
              size="xs"
              className={styles.historyLockFilterClearBtn}
              data-testid="turn-history-clear-powers"
              disabled={historyPowers.length === 0}
              aria-label="Clear nation filters"
              title="Clear nation filters"
              onClick={() => onSelectHistoryPowers([])}
            >
              <X size={12} />
            </IconButton>
          </div>
        )}
        {showActions && onSelectHistoryActions && availableActions && (
          <div className={styles.historyLockFilterRow}>
            <span className={styles.historyLockFilterRowLabel}>Actions</span>
            <ActionFilterChips
              actions={historyActions}
              availableActions={availableActions}
              onSelectActions={onSelectHistoryActions}
              className={styles.historyLockFilterChips}
              chipClassName={styles.historyLockActionChip}
            />
            <IconButton
              size="xs"
              className={styles.historyLockFilterClearBtn}
              data-testid="turn-history-clear-actions"
              disabled={historyActions.length === 0}
              aria-label="Clear action filters"
              title="Clear action filters"
              onClick={() => onSelectHistoryActions([])}
            >
              <X size={12} />
            </IconButton>
          </div>
        )}
      </div>
    </div>
  );
};

/** The bar over a past turn's orders or live suggestion preview, with optional filters or Back to live button. */
export const HistoryLockBar: React.FC<{
  historyLabel: string;
  historyPhase?: string;
  historySeason?: string;
  historyIsAdmin?: boolean;
  historyIsHypothetical?: boolean;
  historyPowers?: readonly Power[];
  historyActions?: readonly HistoryActionType[];
  availableHistoryPowers?: readonly Power[];
  availableHistoryActions?: readonly HistoryActionType[] | null;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  onSelectHistoryPowers?: (powers: Power[]) => void;
  onSelectHistoryActions?: (actions: HistoryActionType[]) => void;
  onReturnToLive?: () => void;
  onRewindToTurn?: () => void;
  rewindingTurn?: boolean;
}> = ({
  historyLabel,
  historyPhase,
  historySeason,
  historyIsAdmin = false,
  historyIsHypothetical = false,
  historyPowers = [],
  historyActions = [],
  availableHistoryPowers,
  availableHistoryActions,
  searchQuery,
  onSearchChange,
  onSelectHistoryPowers,
  onSelectHistoryActions,
  onReturnToLive,
  onRewindToTurn,
  rewindingTurn = false,
}) => (
  <SidebarModeHeader
    data-testid="history-lock-bar"
    data-admin-phase={historyIsAdmin ? 'true' : undefined}
    data-hypothetical={historyIsHypothetical ? 'true' : undefined}
    icon={
      <History
        size={13}
        className={styles.historyLockIcon}
        aria-hidden="true"
      />
    }
    title={
      <>
        Viewing <strong>{historyLabel}</strong>
      </>
    }
    actions={
      onReturnToLive && (
        <SidebarExitButton
          tone={
            historyIsAdmin
              ? 'danger'
              : historyIsHypothetical
                ? 'success'
                : 'warning'
          }
          data-testid="history-lock-live-btn"
          aria-label="Back to live"
          title="Back to live"
          onClick={onReturnToLive}
        />
      )
    }
  >
    {historyIsHypothetical && onRewindToTurn && (
      <Button
        variant="secondary"
        size="sm"
        fullWidth
        className={lockStyles.editFromHereBtn}
        data-testid="btn-edit-from-here"
        disabled={rewindingTurn}
        onClick={onRewindToTurn}
      >
        {rewindingTurn ? (
          <Spinner size={13} />
        ) : (
          <Pencil size={13} aria-hidden="true" />
        )}
        <span>{rewindingTurn ? 'Rewinding…' : 'Edit from here'}</span>
      </Button>
    )}
    {onSelectHistoryPowers && (
      <HistoryFilterSection
        historyPhase={historyPhase}
        historySeason={historySeason}
        historyIsAdmin={historyIsAdmin}
        historyIsHypothetical={historyIsHypothetical}
        historyPowers={historyPowers}
        historyActions={historyActions}
        availableHistoryPowers={availableHistoryPowers}
        availableHistoryActions={availableHistoryActions}
        searchQuery={searchQuery}
        onSearchChange={onSearchChange}
        onSelectHistoryPowers={onSelectHistoryPowers}
        onSelectHistoryActions={onSelectHistoryActions}
      />
    )}
  </SidebarModeHeader>
);
