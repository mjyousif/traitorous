import type React from 'react';
import { SegmentedControl, type SegmentedOption } from '../ui/SegmentedControl';
import styles from './UnitOrderList.module.css';
import { UnitSearchInput } from './UnitSearchInput';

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
    <UnitSearchInput
      value={searchQuery}
      onChange={onSearchChange}
      inputTestId="unit-search-input"
      clearTestId="unit-search-clear"
      clearTitle="Clear search"
    />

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
