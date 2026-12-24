import { ChevronDown, SlidersHorizontal, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { getAllPowers, useOptionalMapPack } from '../../map/mapPackStore';
import { cx } from '../../utils/cx';
import {
  activeFilterCount,
  BROWSE_SEASONS,
  type BrowseFilters,
  type BrowseSeason,
  DEFAULT_BROWSE_FILTERS,
  FIRST_YEAR,
  hasActiveFilters,
  parseYear,
  type SeatFilter,
  type TurnOp,
  toggleCountry,
} from '../../utils/lobbyBrowse';
import {
  accessiblePowerColor,
  powerCode,
  powerShortName,
} from '../../utils/powerHelpers';
import powerHeaderStyles from '../macro/PowerHeader.module.css';
import { UnitSearchInput } from '../macro/UnitSearchInput';
import { PowerFilterChips } from '../tools/TurnHistorySelector';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../ui/IconSelectDropdown';
import { PowerFlag } from '../ui/PowerFlag';
import { SegmentedControl } from '../ui/SegmentedControl';
import { TextInput } from '../ui/TextInput';
import { ToggleButton } from '../ui/ToggleButton';
import styles from './GameBrowserFilters.module.css';

const TURN_OP_OPTIONS: IconSelectOption<TurnOp>[] = [
  { value: 'at', label: 'At' },
  { value: 'before', label: 'Before' },
  { value: 'after', label: 'After' },
];

const SEASON_OPTIONS: IconSelectOption<BrowseSeason>[] = BROWSE_SEASONS.map(
  (s) => ({ value: s, label: s }),
);

const SEAT_OPTIONS: { value: SeatFilter; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'full', label: 'Full' },
  { value: 'all', label: 'All' },
];

export interface GameBrowserFiltersProps {
  filters: BrowseFilters;
  onChange: (next: BrowseFilters) => void;
  variant?: 'card' | 'page';
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
}

/** The browser's toolbar: open or full games, countries still free, and the turn. */
export const GameBrowserFilters: React.FC<GameBrowserFiltersProps> = ({
  filters,
  onChange,
  variant = 'card',
  searchQuery = '',
  onSearchChange,
}) => {
  const pack = useOptionalMapPack();
  const allPowers = pack?.allPowers ?? getAllPowers();
  const set = (patch: Partial<BrowseFilters>) =>
    onChange({ ...filters, ...patch });

  // Phone collapses the multi-row filter toolbar behind a single toggle bar until tapped.
  const [expandedOnCompact, setExpandedOnCompact] = useState(false);
  const activeCount = activeFilterCount(filters);

  // The year as typed: "19" is on its way to 1903, so it can't live in the filters.
  const [yearText, setYearText] = useState(filters.year?.toString() ?? '');
  if (filters.year === null && parseYear(yearText) !== null) {
    setYearText(''); // the filters were cleared
  }
  const typeYear = (text: string) => {
    setYearText(text);
    const year = parseYear(text);
    if (year !== filters.year) set({ year });
  };

  const isPage = variant === 'page';
  const hasTurnFilter = Boolean(
    filters.turnOp || filters.season || filters.year,
  );
  const [pageFiltersOpen, setPageFiltersOpen] = useState(false);
  const advancedFilterCount =
    (filters.countries.length > 0 ? 1 : 0) + (hasTurnFilter ? 1 : 0);

  if (isPage) {
    return (
      <div
        className={cx(
          styles.filters,
          powerHeaderStyles.historyLockFilterSection,
        )}
        data-testid="browser-filters"
        data-variant="page"
      >
        <div className={styles.pageToolbar}>
          {onSearchChange && (
            <div className={styles.toolbarSearch}>
              <UnitSearchInput
                value={searchQuery}
                onChange={onSearchChange}
                inputTestId="browser-search-input"
                clearTestId="browser-search-clear"
                inputClassName={styles.toolbarSearchInput}
                placeholder="Search games or hosts…"
                ariaLabel="Search games or hosts"
                clearTitle="Clear search"
              />
            </div>
          )}
          <SegmentedControl
            ariaLabel="Seats"
            size="md"
            value={filters.seats}
            options={SEAT_OPTIONS}
            className={styles.toolbarSeats}
            onChange={(seats) => set({ seats })}
          />
          <Button
            variant="ghost"
            size="sm"
            className={styles.pageFilterToggle}
            data-testid="browser-page-filters-toggle"
            aria-expanded={pageFiltersOpen}
            onClick={() => setPageFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>
              {advancedFilterCount > 0
                ? `Filters (${advancedFilterCount})`
                : 'Filters'}
            </span>
            <ChevronDown
              size={14}
              className={styles.toggleChevron}
              data-open={pageFiltersOpen ? 'true' : undefined}
              aria-hidden="true"
            />
          </Button>
        </div>

        {pageFiltersOpen && (
          <div className={powerHeaderStyles.historyLockFilterRows}>
            <div className={styles.pageFilterRow}>
              <span className={powerHeaderStyles.historyLockFilterRowLabel}>
                Nations
              </span>
              <PowerFilterChips
                powers={filters.countries}
                availablePowers={allPowers}
                disabled={false}
                showAllChip={false}
                onSelectPowers={(countries) => set({ countries })}
                className={powerHeaderStyles.historyLockFilterChips}
                chipClassName={powerHeaderStyles.historyLockFilterChip}
              />
              {filters.countries.length > 0 && (
                <IconButton
                  size="xs"
                  className={powerHeaderStyles.historyLockFilterClearBtn}
                  aria-label="Clear nation filters"
                  title="Clear nation filters"
                  onClick={() => set({ countries: [] })}
                >
                  <X size={12} />
                </IconButton>
              )}
            </div>

            <div className={styles.pageFilterRow}>
              <span className={powerHeaderStyles.historyLockFilterRowLabel}>
                Turn
              </span>
              <div className={styles.turnFields}>
                <IconSelectDropdown
                  value={filters.turnOp}
                  options={TURN_OP_OPTIONS}
                  emptyOption={{ label: 'Any turn' }}
                  ariaLabel="Turn comparison"
                  compact
                  classNames={{
                    root: styles.turnDropdown,
                    trigger: styles.turnDropdownTrigger,
                  }}
                  onChange={(turnOp) => set({ turnOp })}
                />
                <IconSelectDropdown
                  value={filters.season}
                  options={SEASON_OPTIONS}
                  emptyOption={{ label: 'Any season' }}
                  ariaLabel="Turn season"
                  disabled={!filters.turnOp}
                  compact
                  classNames={{
                    root: styles.turnDropdown,
                    trigger: styles.turnDropdownTrigger,
                  }}
                  onChange={(season) => set({ season })}
                />
                <TextInput
                  aria-label="Turn year"
                  type="number"
                  min={FIRST_YEAR}
                  placeholder="Year"
                  className={styles.yearInput}
                  data-field="year"
                  disabled={!filters.turnOp}
                  value={yearText}
                  onChange={(e) => typeYear(e.target.value)}
                />
              </div>
              {hasTurnFilter && (
                <IconButton
                  size="xs"
                  className={powerHeaderStyles.historyLockFilterClearBtn}
                  aria-label="Clear turn filter"
                  title="Clear turn filter"
                  onClick={() => {
                    setYearText('');
                    set({ turnOp: null, season: null, year: null });
                  }}
                >
                  <X size={12} />
                </IconButton>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={styles.filters}
      data-testid="browser-filters"
      data-variant={variant}
    >
      <div className={styles.compactToggleRow}>
        <button
          type="button"
          className={styles.toggleBtn}
          data-testid="browser-filters-toggle"
          aria-expanded={expandedOnCompact}
          onClick={() => setExpandedOnCompact((open) => !open)}
        >
          <SlidersHorizontal size={14} aria-hidden="true" />
          <span>
            {activeCount > 0 ? `Filters (${activeCount})` : 'Filters'}
          </span>
          <ChevronDown
            size={14}
            className={styles.toggleChevron}
            data-open={expandedOnCompact ? 'true' : undefined}
            aria-hidden="true"
          />
        </button>
        {activeCount > 0 && !expandedOnCompact && (
          <button
            type="button"
            className={styles.quickClear}
            data-testid="browser-filters-quick-clear"
            onClick={() => onChange(DEFAULT_BROWSE_FILTERS)}
          >
            <X size={12} aria-hidden="true" />
            <span>Clear</span>
          </button>
        )}
      </div>

      <div
        className={styles.filtersBody}
        data-testid="browser-filters-body"
        data-open={expandedOnCompact ? 'true' : undefined}
      >
        <div className={styles.row}>
          <SegmentedControl
            ariaLabel="Seats"
            size="sm"
            value={filters.seats}
            options={SEAT_OPTIONS}
            onChange={(seats) => set({ seats })}
          />

          <fieldset className={styles.countries} aria-label="Countries open">
            <span className={styles.label}>Countries open</span>
            {allPowers.map((power) => {
              const on = filters.countries.includes(power);
              return (
                <ToggleButton
                  key={power}
                  active={on}
                  title={`${powerShortName(power)} must be unclaimed`}
                  className={styles.chip}
                  style={
                    on
                      ? { borderColor: accessiblePowerColor(power) }
                      : undefined
                  }
                  onClick={() =>
                    set({ countries: toggleCountry(filters.countries, power) })
                  }
                >
                  <PowerFlag power={power} width={16} height={11} />
                  <span>{powerCode(power)}</span>
                </ToggleButton>
              );
            })}
          </fieldset>
        </div>

        <div className={styles.row}>
          <span className={styles.label}>Turn</span>
          <select
            aria-label="Turn comparison"
            className={styles.field}
            value={filters.turnOp ?? ''}
            onChange={(e) =>
              set({ turnOp: (e.target.value || null) as TurnOp | null })
            }
          >
            <option value="">Any turn</option>
            <option value="at">At</option>
            <option value="before">Before</option>
            <option value="after">After</option>
          </select>
          <select
            aria-label="Turn season"
            className={styles.field}
            value={filters.season ?? ''}
            disabled={!filters.turnOp}
            onChange={(e) =>
              set({ season: (e.target.value || null) as BrowseSeason | null })
            }
          >
            <option value="">Any season</option>
            {BROWSE_SEASONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <input
            aria-label="Turn year"
            type="number"
            min={FIRST_YEAR}
            placeholder="Year"
            className={styles.field}
            data-field="year"
            disabled={!filters.turnOp}
            value={yearText}
            onChange={(e) => typeYear(e.target.value)}
          />
          {hasActiveFilters(filters) && (
            <Button
              variant="ghost"
              size="sm"
              className={styles.clear}
              onClick={() => onChange(DEFAULT_BROWSE_FILTERS)}
            >
              <X size={12} />
              <span>Clear filters</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};
