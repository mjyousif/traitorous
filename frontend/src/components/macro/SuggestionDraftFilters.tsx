import { Anchor, Filter, Swords, X } from 'lucide-react';
import type React from 'react';
import type { Power } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { PowerFilterChips } from '../tools/TurnHistorySelector';
import turnHistoryStyles from '../tools/TurnHistorySelector.module.css';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import powerHeaderStyles from './PowerHeader.module.css';
import styles from './SuggestionDraftSidebar.module.css';
import { UnitSearchInput } from './UnitSearchInput';

export type UnitTypeChip = 'A' | 'F';

const UNIT_TYPE_CHIPS: readonly {
  type: UnitTypeChip;
  label: string;
  testId: string;
  Icon: React.FC<{ size?: number }>;
}[] = [
  { type: 'A', label: 'Army', testId: 'unit-filter-army', Icon: Swords },
  { type: 'F', label: 'Fleet', testId: 'unit-filter-fleet', Icon: Anchor },
];

export interface SuggestionDraftFiltersProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  availablePowers: readonly Power[];
  selectedPowers: readonly Power[];
  onSelectPowers: (powers: Power[]) => void;
  selectedUnitTypes?: readonly UnitTypeChip[];
  onSelectUnitTypes?: (types: UnitTypeChip[]) => void;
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
  selectedUnitTypes,
  onSelectUnitTypes,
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
      {!hideSearch && (
        <div className={styles.searchRow}>
          <UnitSearchInput
            value={searchQuery}
            onChange={onSearchChange}
            inputTestId="suggestion-search-input"
            clearTestId="suggestion-search-clear"
            inputClassName={styles.searchInput}
            clearTitle="Clear search"
          />
        </div>
      )}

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
          <IconButton
            size="xs"
            className={powerHeaderStyles.historyLockFilterClearBtn}
            data-testid="suggestion-clear-powers"
            disabled={selectedPowers.length === 0}
            aria-label="Clear nation filters"
            title="Clear nation filters"
            onClick={() => onSelectPowers([])}
          >
            <X size={12} />
          </IconButton>
        </div>
      )}

      {selectedUnitTypes !== undefined && onSelectUnitTypes && (
        <div className={powerHeaderStyles.historyLockFilterRow}>
          <span className={powerHeaderStyles.historyLockFilterRowLabel}>
            Units
          </span>
          <fieldset
            className={cx(
              turnHistoryStyles.turnHistoryPowers,
              powerHeaderStyles.historyLockFilterChips,
            )}
            aria-label="Unit types shown"
            data-testid="unit-type-filter"
          >
            {UNIT_TYPE_CHIPS.map(({ type, label, testId, Icon }) => {
              const selected = selectedUnitTypes.includes(type);
              return (
                <Button
                  key={type}
                  variant="ghost"
                  className={cx(
                    turnHistoryStyles.turnHistoryChip,
                    turnHistoryStyles.turnHistoryActionChip,
                    powerHeaderStyles.historyLockActionChip,
                  )}
                  data-testid={testId}
                  data-active={selected ? 'true' : undefined}
                  aria-pressed={selected}
                  onClick={() => {
                    const next = selected
                      ? selectedUnitTypes.filter((t) => t !== type)
                      : [...selectedUnitTypes, type];
                    // Selecting every unit type is the same as no filter, so clear the row.
                    onSelectUnitTypes(
                      next.length === UNIT_TYPE_CHIPS.length ? [] : next,
                    );
                  }}
                >
                  <Icon size={11} aria-hidden="true" />
                  <span>{label}</span>
                </Button>
              );
            })}
          </fieldset>
          <IconButton
            size="xs"
            className={powerHeaderStyles.historyLockFilterClearBtn}
            data-testid="suggestion-clear-unit-types"
            disabled={selectedUnitTypes.length === 0}
            aria-label="Clear unit type filters"
            title="Clear unit type filters"
            onClick={() => onSelectUnitTypes([])}
          >
            <X size={12} />
          </IconButton>
        </div>
      )}
    </div>
  </div>
);
