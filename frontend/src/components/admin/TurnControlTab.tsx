import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import type React from 'react';
import { useMapPack } from '../../map/mapPackStore';
import type { TurnHistoryEntry } from '../../types/diplomacy';
import { turnLabel } from '../../utils/turnFormat';
import { Button } from '../ui/Button';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../ui/IconSelectDropdown';
import { Spinner } from '../ui/Spinner';
import styles from './TurnControlTab.module.css';

const SEASON_OPTIONS: IconSelectOption[] = [
  {
    value: 'Spring',
    label: 'Spring',
    testId: 'select-admin-season-option-spring',
  },
  { value: 'Fall', label: 'Fall', testId: 'select-admin-season-option-fall' },
  {
    value: 'Winter',
    label: 'Winter',
    testId: 'select-admin-season-option-winter',
  },
];

const PHASE_OPTIONS: IconSelectOption[] = [
  {
    value: 'Movement',
    label: 'Movement',
    testId: 'select-admin-phase-option-movement',
  },
  {
    value: 'Retreats',
    label: 'Retreats',
    testId: 'select-admin-phase-option-retreats',
  },
  {
    value: 'Adjustments',
    label: 'Adjustments',
    testId: 'select-admin-phase-option-adjustments',
  },
];

export interface TurnControlTabProps {
  canRollback: boolean;
  historyEntries?: TurnHistoryEntry[];
  selectedSnapshotIndex?: number | null;
  onSelectSnapshotIndex?: (index: number) => void;
  loading: boolean;
  loadingAction?: 'rollback' | 'set-turn' | null;
  handleRollback: (event: React.MouseEvent) => void | Promise<void>;
  selectedSeason: string;
  setSelectedSeason: (val: string) => void;
  selectedYear: number;
  setSelectedYear: (val: number) => void;
  selectedPhase: string;
  setSelectedPhase: (val: string) => void;
  handleSetTurn: () => void;
  useNativeSelect?: boolean;
}

export const TurnControlTab: React.FC<TurnControlTabProps> = ({
  canRollback,
  historyEntries = [],
  selectedSnapshotIndex = null,
  onSelectSnapshotIndex,
  loading,
  loadingAction = null,
  handleRollback,
  selectedSeason,
  setSelectedSeason,
  selectedYear,
  setSelectedYear,
  selectedPhase,
  setSelectedPhase,
  handleSetTurn,
  useNativeSelect = false,
}) => {
  const { manifest } = useMapPack();
  const minYear = manifest.startYear;
  const maxYear = Math.max(minYear + 50, 1950);
  const snapshotOptions: IconSelectOption[] = [...historyEntries]
    .reverse()
    .map((entry) => ({
      value: String(entry.index),
      label: turnLabel(entry),
      testId: `select-admin-rollback-snapshot-option-${entry.index}`,
    }));

  return (
    <div className={styles.adminTabPanel}>
      <div className={styles.adminCardSection}>
        <div className={styles.adminCardTitleRow}>
          <Undo2 size={16} className={styles.sectionIconGold} />
          <h4>Revert to Past Turn</h4>
        </div>
        <p className={styles.adminSectionDesc}>
          Revert the game to a previously played turn snapshot.
        </p>

        <div className={styles.adminRollbackActionBox}>
          <div className={styles.adminRollbackSelectGroup}>
            <IconSelectDropdown
              useNative={useNativeSelect}
              classNames={{
                trigger: styles.adminSelectTrigger,
                native: styles.adminSelectNative,
              }}
              id="admin-rollback-snapshot-select"
              testId="select-admin-rollback-snapshot"
              value={
                selectedSnapshotIndex !== null
                  ? String(selectedSnapshotIndex)
                  : null
              }
              options={snapshotOptions}
              disabled={!canRollback || snapshotOptions.length === 0 || loading}
              placeholder="No snapshots available"
              onChange={(val) => {
                if (val !== null && onSelectSnapshotIndex) {
                  onSelectSnapshotIndex(Number(val));
                }
              }}
            />
          </div>
          <Button
            variant="secondary"
            fullWidth
            data-testid="btn-admin-rollback"
            className={styles.rollback}
            disabled={
              !canRollback ||
              loading ||
              (snapshotOptions.length > 0 && selectedSnapshotIndex === null)
            }
            onClick={handleRollback}
          >
            {loadingAction === 'rollback' ? (
              <Spinner size={15} />
            ) : (
              <RotateCcw size={15} />
            )}
            <span>
              {loadingAction === 'rollback' ? 'Reverting…' : 'Revert'}
            </span>
          </Button>
        </div>
      </div>

      <div className={styles.adminCardSection}>
        <div className={styles.adminCardTitleRow}>
          <Calendar size={16} className={styles.sectionIconGold} />
          <h4>Adjust Game Clock &amp; Season</h4>
        </div>
        <p className={styles.adminSectionDesc}>
          Directly adjust the current season, year, or phase to fix scheduling
          or timeline mistakes.
        </p>

        <div className={styles.adminFormGrid3}>
          <div className={styles.adminFormGroup}>
            <label htmlFor="admin-clock-season-select">Season</label>
            <IconSelectDropdown
              useNative={useNativeSelect}
              classNames={{
                trigger: styles.adminSelectTrigger,
                native: styles.adminSelectNative,
              }}
              id="admin-clock-season-select"
              testId="select-admin-season"
              value={selectedSeason}
              options={SEASON_OPTIONS}
              onChange={(val) => {
                if (val) setSelectedSeason(val);
              }}
            />
          </div>
          <div className={styles.adminFormGroup}>
            <label htmlFor="admin-clock-year-input">Year</label>
            <div className={styles.adminYearStepper}>
              <input
                id="admin-clock-year-input"
                type="number"
                data-testid="input-admin-year"
                className={styles.adminYearInput}
                min={minYear}
                max={maxYear}
                value={selectedYear}
                onChange={(e) =>
                  setSelectedYear(parseInt(e.target.value, 10) || minYear)
                }
              />
              <div className={styles.adminYearStepperBtns}>
                <button
                  type="button"
                  data-testid="btn-admin-year-up"
                  className={styles.adminYearStepBtn}
                  aria-label="Increase year"
                  disabled={selectedYear >= maxYear}
                  onClick={() =>
                    setSelectedYear(
                      Math.min(maxYear, (selectedYear || minYear) + 1),
                    )
                  }
                >
                  <ChevronUp size={11} />
                </button>
                <button
                  type="button"
                  data-testid="btn-admin-year-down"
                  className={styles.adminYearStepBtn}
                  aria-label="Decrease year"
                  disabled={selectedYear <= minYear}
                  onClick={() =>
                    setSelectedYear(
                      Math.max(minYear, (selectedYear || minYear) - 1),
                    )
                  }
                >
                  <ChevronDown size={11} />
                </button>
              </div>
            </div>
          </div>
          <div className={styles.adminFormGroup}>
            <label htmlFor="admin-clock-phase-select">Phase</label>
            <IconSelectDropdown
              useNative={useNativeSelect}
              classNames={{
                trigger: styles.adminSelectTrigger,
                native: styles.adminSelectNative,
              }}
              id="admin-clock-phase-select"
              testId="select-admin-phase"
              value={selectedPhase}
              options={PHASE_OPTIONS}
              onChange={(val) => {
                if (val) setSelectedPhase(val);
              }}
            />
          </div>
        </div>

        <div className={styles.adminFormActionsRow}>
          <Button
            variant="secondary"
            fullWidth
            disabled={loading}
            onClick={handleSetTurn}
          >
            {loadingAction === 'set-turn' ? (
              <Spinner size={14} />
            ) : (
              <Check size={14} />
            )}
            <span>{loadingAction === 'set-turn' ? 'Applying…' : 'Apply'}</span>
          </Button>
        </div>
      </div>
    </div>
  );
};
