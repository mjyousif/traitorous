import { Filter, Search, X } from 'lucide-react';
import type React from 'react';
import type { Power } from '../../types/diplomacy';
import { PowerFilterChips } from '../tools/TurnHistorySelector';
import { Button } from '../ui/Button';
import powerHeaderStyles from './PowerHeader.module.css';
import styles from './SuggestionDraftSidebar.module.css';
import unitOrderListStyles from './UnitOrderList.module.css';

export interface SuggestionDraftFiltersProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  availablePowers: readonly Power[];
  selectedPowers: readonly Power[];
  onSelectPowers: (powers: Power[]) => void;
  showFilterHeader?: boolean;
  hypothetical?: boolean;
  hideSearch?: boolean;
}

/** Nation filter chips and unit search bar inside the suggestion draft header. */
export const SuggestionDraftFilters: React.FC<SuggestionDraftFiltersProps> = ({
  searchQuery,
  onSearchChange,
  availablePowers,
  selectedPowers,
  onSelectPowers,
  showFilterHeader = false,
  hypothetical = false,
  hideSearch = false,
}) => (
  <div
    className={powerHeaderStyles.historyLockFilterSection}
    data-hypothetical={hypothetical ? 'true' : undefined}
  >
    {showFilterHeader && (
      <div
        className={powerHeaderStyles.historyLockFilterHeader}
        data-testid="hypothetical-filter-header"
      >
        <Filter
          size={12}
          className={powerHeaderStyles.historyLockFilterIcon}
          aria-hidden="true"
        />
        <span>Filters</span>
      </div>
    )}
    <div className={powerHeaderStyles.historyLockFilterRows}>
      {availablePowers.length > 1 && (
        <div className={powerHeaderStyles.historyLockFilterRow}>
          <span className={powerHeaderStyles.historyLockFilterRowLabel}>
            Nations
          </span>
          <PowerFilterChips
            powers={selectedPowers}
            availablePowers={availablePowers}
            disabled={false}
            showAllChip={false}
            onSelectPowers={onSelectPowers}
            className={powerHeaderStyles.historyLockFilterChips}
            chipClassName={powerHeaderStyles.historyLockFilterChip}
          />
          <Button
            variant="ghost"
            className={powerHeaderStyles.historyLockFilterClearBtn}
            data-testid="suggestion-clear-powers"
            disabled={selectedPowers.length === 0}
            aria-label="Clear nation filters"
            title="Clear nation filters"
            onClick={() => onSelectPowers([])}
          >
            <X size={12} />
          </Button>
        </div>
      )}

      {!hideSearch && (
        <div className={styles.searchRow}>
          <div className={unitOrderListStyles.unitSearchWrap}>
            <Search
              size={13}
              className={unitOrderListStyles.unitSearchIcon}
              aria-hidden="true"
            />
            <input
              type="text"
              className={unitOrderListStyles.unitSearchInput}
              data-testid="suggestion-search-input"
              placeholder="Search units…"
              aria-label="Search units"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
            />
            {searchQuery && (
              <Button
                variant="ghost"
                className={unitOrderListStyles.unitSearchClear}
                data-testid="suggestion-search-clear"
                aria-label="Clear search"
                title="Clear search"
                onClick={() => onSearchChange('')}
              >
                <X size={12} />
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  </div>
);
