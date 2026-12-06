import { Search, X } from 'lucide-react';
import type React from 'react';
import { SegmentedControl, type SegmentedOption } from '../ui/SegmentedControl';
import { TextInput } from '../ui/TextInput';
import styles from './UnitOrderList.module.css';

export type UnitTypeFilter = 'ALL' | 'A' | 'F';

export const TYPE_FILTER_OPTIONS: readonly SegmentedOption<UnitTypeFilter>[] = [
  { value: 'ALL', label: 'All', testId: 'unit-filter-all' },
  { value: 'A', label: 'Army', testId: 'unit-filter-army' },
  { value: 'F', label: 'Fleet', testId: 'unit-filter-fleet' },
];

interface UnitListFilterBarProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  typeFilter: UnitTypeFilter;
  onTypeFilterChange: (value: UnitTypeFilter) => void;
  hideTypeFilter?: boolean;
}

/** Search bar and Army/Fleet segmented filter above the unit cards. */
export const UnitListFilterBar: React.FC<UnitListFilterBarProps> = ({
  searchQuery,
  onSearchChange,
  typeFilter,
  onTypeFilterChange,
  hideTypeFilter = false,
}) => (
  <div className={styles.unitFilterBar} data-testid="unit-filter-bar">
    <div className={styles.unitSearchWrap}>
      <Search size={13} className={styles.unitSearchIcon} aria-hidden="true" />
      <TextInput
        className={styles.unitSearchInput}
        data-testid="unit-search-input"
        placeholder="Search units…"
        aria-label="Search units"
        value={searchQuery}
        onChange={(e) => onSearchChange(e.target.value)}
      />
      {searchQuery && (
        <button
          type="button"
          className={styles.unitSearchClear}
          data-testid="unit-search-clear"
          aria-label="Clear search"
          title="Clear search"
          onClick={() => onSearchChange('')}
        >
          <X size={12} />
        </button>
      )}
    </div>

    {!hideTypeFilter && (
      <SegmentedControl
        value={typeFilter}
        options={TYPE_FILTER_OPTIONS}
        onChange={onTypeFilterChange}
        ariaLabel="Filter units by type"
        semantics="toggle"
        tone="gold"
        size="sm"
        testId="unit-type-filter"
        className={styles.unitTypeSegmented}
      />
    )}
  </div>
);
