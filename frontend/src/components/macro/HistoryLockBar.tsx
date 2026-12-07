import { Filter, History, LogOut, Search, X } from 'lucide-react';
import type React from 'react';
import type { Power } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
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
import { TextInput } from '../ui/TextInput';
import styles from './PowerHeader.module.css';
import suggestionStyles from './SuggestionDraftSidebar.module.css';
import unitOrderListStyles from './UnitOrderList.module.css';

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
            <div className={unitOrderListStyles.unitSearchWrap}>
              <Search
                size={13}
                className={unitOrderListStyles.unitSearchIcon}
                aria-hidden="true"
              />
              <TextInput
                className={cx(
                  unitOrderListStyles.unitSearchInput,
                  styles.historySearchInput,
                )}
                data-testid="history-search-input"
                placeholder="Search units…"
                aria-label="Search units"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
              />
              {searchQuery && (
                <Button
                  variant="ghost"
                  className={unitOrderListStyles.unitSearchClear}
                  data-testid="history-search-clear"
                  aria-label="Clear search"
                  onClick={() => onSearchChange('')}
                >
                  <X size={12} aria-hidden="true" />
                </Button>
              )}
            </div>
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
            <button
              type="button"
              className={styles.historyLockFilterClearBtn}
              data-testid="turn-history-clear-powers"
              disabled={historyPowers.length === 0}
              aria-label="Clear nation filters"
              title="Clear nation filters"
              onClick={() => onSelectHistoryPowers([])}
            >
              <X size={12} />
            </button>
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
            <button
              type="button"
              className={styles.historyLockFilterClearBtn}
              data-testid="turn-history-clear-actions"
              disabled={historyActions.length === 0}
              aria-label="Clear action filters"
              title="Clear action filters"
              onClick={() => onSelectHistoryActions([])}
            >
              <X size={12} />
            </button>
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
}) => (
  <div
    className={styles.historyLockBar}
    data-testid="history-lock-bar"
    data-admin-phase={historyIsAdmin ? 'true' : undefined}
    data-hypothetical={historyIsHypothetical ? 'true' : undefined}
  >
    <div className={styles.historyLockMainRow}>
      <History
        size={13}
        className={styles.historyLockIcon}
        aria-hidden="true"
      />
      <span className={styles.historyLockLabel}>
        Viewing <strong>{historyLabel}</strong>
      </span>
      {onReturnToLive && (
        <Button
          variant="ghost"
          className={styles.historyLockLiveBtn}
          data-testid="history-lock-live-btn"
          aria-label="Back to live"
          title="Back to live"
          onClick={onReturnToLive}
        >
          <LogOut size={13} aria-hidden="true" />
        </Button>
      )}
    </div>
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
  </div>
);
