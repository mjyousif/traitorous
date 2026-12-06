import {
  ChevronDown,
  Eye,
  Filter,
  Flag,
  Handshake,
  History,
  X,
} from 'lucide-react';
import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { Power, ValidationIssue } from '../../types/diplomacy';
import {
  ALL_ADJUSTMENT_ACTIONS,
  ALL_HISTORY_ACTIONS,
  type HistoryActionType,
} from '../../utils/historyHelpers';
import type { OrderProgress } from '../../utils/orderProgress';
import {
  ActionFilterChips,
  PowerFilterChips,
} from '../tools/TurnHistorySelector';
import { Button } from '../ui/Button';
import { PowerFlag } from '../ui/PowerFlag';
import { Spinner } from '../ui/Spinner';
import styles from './PowerHeader.module.css';

/** Civil Disorder status badge (hidden unless surrendered). */
export const StatusBadge: React.FC<{
  isSurrendered: boolean;
  isFinalized?: boolean;
  blockingIssues?: ValidationIssue[];
}> = ({ isSurrendered }) => {
  if (!isSurrendered) return null;
  return (
    <div>
      <span
        className={styles.statusBadge}
        data-testid="status-badge"
        data-status="surrendered"
      >
        <Flag size={11} /> Civil Disorder
      </span>
    </div>
  );
};

/** What the phase asks of this power: winter builds or disbands, or the retreat count. */
export const PhaseContext: React.FC<{
  activePower: Power;
  progress: OrderProgress;
  isAdjustmentPhase: boolean;
  isRetreatPhase: boolean;
}> = ({ activePower, progress, isAdjustmentPhase, isRetreatPhase }) => {
  const {
    buildCount,
    buildHomes,
    maxAllowedBuilds,
    assignedBuildsCount,
    neededDisbands,
    assignedDisbandsCount,
    myActiveFieldUnits,
    myDislodgedUnits,
    scCountByPower,
  } = progress;
  return (
    <>
      {isAdjustmentPhase && (
        <div
          className={styles.macroPhaseContextBox}
          data-testid="macro-phase-context-box"
          data-phase="adjustment"
        >
          <strong>WINTER ADJUSTMENTS:</strong>{' '}
          {buildCount > 0 && buildHomes.length > 0
            ? `Build up to ${maxAllowedBuilds} unit${maxAllowedBuilds > 1 ? 's' : ''} in open home centers (${assignedBuildsCount}/${maxAllowedBuilds} assigned).`
            : buildCount > 0 && buildHomes.length === 0
              ? `+${buildCount} surplus, but home centers are occupied.`
              : buildCount < 0
                ? `Disband ${neededDisbands} unit${neededDisbands > 1 ? 's' : ''} (${assignedDisbandsCount}/${neededDisbands} selected).`
                : `Forces in equilibrium (${myActiveFieldUnits.length} units = ${scCountByPower[activePower]} SCs).`}
        </div>
      )}

      {isRetreatPhase && (
        <div
          className={styles.macroPhaseContextBox}
          data-testid="macro-phase-context-box"
          data-phase="retreat"
        >
          <strong>RETREAT PHASE:</strong>{' '}
          {myDislodgedUnits.length > 0
            ? `${myDislodgedUnits.length} dislodged unit${myDislodgedUnits.length > 1 ? 's' : ''} must Retreat or Disband.`
            : 'No dislodged units. Awaiting other powers.'}
        </div>
      )}
    </>
  );
};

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
  onSelectHistoryPowers: (powers: Power[]) => void;
  onSelectHistoryActions?: (actions: HistoryActionType[]) => void;
}> = ({
  historyPhase,
  historySeason,
  historyIsAdmin = false,
  historyIsHypothetical = false,
  historyPowers = [],
  historyActions = [],
  onSelectHistoryPowers,
  onSelectHistoryActions,
}) => {
  const availableActions = actionsForTurn(historyPhase, historySeason);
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
        <div className={styles.historyLockFilterRow}>
          <span className={styles.historyLockFilterRowLabel}>Nations</span>
          <PowerFilterChips
            powers={historyPowers}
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
        {onSelectHistoryActions && availableActions && (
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
        <button
          type="button"
          className={styles.historyLockLiveBtn}
          data-testid="history-lock-live-btn"
          onClick={onReturnToLive}
        >
          Back to live
        </button>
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
        onSelectHistoryPowers={onSelectHistoryPowers}
        onSelectHistoryActions={onSelectHistoryActions}
      />
    )}
  </div>
);

/** Handshake icon button in the power header to propose a draw or inspect an active proposal. */
export const DrawButton: React.FC<{
  hasProposal: boolean;
  compact: boolean;
  onClick: () => void;
}> = ({ hasProposal, compact, onClick }) => (
  <Button
    variant="ghost"
    data-testid="draw-propose-btn"
    data-compact={compact ? 'true' : undefined}
    data-proposed={hasProposal ? 'true' : undefined}
    aria-label={hasProposal ? 'View draw proposal' : 'Propose draw'}
    title={hasProposal ? 'Draw proposed — click to respond' : 'Propose draw'}
    className={styles.drawHeaderBtn}
    onClick={onClick}
  >
    <Handshake size={compact ? 13 : 14} aria-hidden="true" />
  </Button>
);

/** Eye toggle button for entering/exiting Hypothetical Mode in multiplayer. */
export const HypotheticalButton: React.FC<{
  sandboxMode: boolean;
  togglingSandbox: boolean;
  compact: boolean;
  onToggle: () => void;
}> = ({ sandboxMode, togglingSandbox, compact, onToggle }) => (
  <Button
    variant="ghost"
    data-testid="btn-toggle-sandbox"
    data-compact={compact ? 'true' : undefined}
    data-active={sandboxMode ? 'true' : undefined}
    aria-pressed={sandboxMode}
    aria-label={
      sandboxMode ? 'Exit Hypothetical Mode' : 'Enter Hypothetical Mode'
    }
    title={
      togglingSandbox
        ? sandboxMode
          ? 'Exiting Hypothetical Mode…'
          : 'Entering Hypothetical Mode…'
        : sandboxMode
          ? 'Exit Hypothetical Mode (Discard Guesses)'
          : 'Enter Hypothetical Mode'
    }
    className={styles.hypotheticalHeaderBtn}
    disabled={togglingSandbox}
    onClick={onToggle}
  >
    {togglingSandbox ? (
      <Spinner size={compact ? 13 : 14} />
    ) : (
      <Eye size={compact ? 13 : 14} aria-hidden="true" />
    )}
  </Button>
);

interface PowerHeaderProps {
  /** 'panel' is the desktop banner's top row, 'sheet' is the phone peek's status row. */
  variant: 'panel' | 'sheet';
  activePower: Power;
  progress: OrderProgress;
  isSurrendered: boolean;
  isFinalized: boolean;
  /** The past-turn lock: the sheet's row goes inert with the rest of its peek. */
  locked: boolean;
  /** Phone sheet only: true when tapping the power opens the 1-tap 7-power switcher. */
  canSwitchPower?: boolean;
  powerSwitcherOpen?: boolean;
  onTogglePowerSwitcher?: () => void;
  /** Optional Openings, Draw, Hypothetical Mode, and Clear buttons rendered right-aligned in the power header row. */
  openingsButton?: React.ReactNode;
  drawButton?: React.ReactNode;
  hypotheticalButton?: React.ReactNode;
  clearAllButton?: React.ReactNode;
  /** True while ClearAllButton is showing its full-width Clear All / Cancel confirmation. */
  isClearingAll?: boolean;
}

/** Which power the player commands and its status. */
export const PowerHeader: React.FC<PowerHeaderProps> = ({
  variant,
  activePower,
  progress,
  isSurrendered,
  isFinalized,
  locked,
  canSwitchPower = false,
  powerSwitcherOpen = false,
  onTogglePowerSwitcher,
  openingsButton,
  drawButton,
  hypotheticalButton,
  clearAllButton,
  isClearingAll = false,
}) => {
  const powerMeta = getPowerMeta(activePower);
  const { myBlockingIssues } = progress;
  const statusBadge = (
    <StatusBadge
      isSurrendered={isSurrendered}
      isFinalized={isFinalized}
      blockingIssues={myBlockingIssues}
    />
  );

  if (variant === 'sheet') {
    return (
      <div
        className={styles.macroSheetStatusRow}
        data-testid="macro-sheet-status-row"
        data-clearing={isClearingAll ? 'true' : undefined}
        inert={locked || undefined}
      >
        {!isClearingAll &&
          (canSwitchPower && onTogglePowerSwitcher ? (
            <button
              type="button"
              className={styles.powerSwitcherTrigger}
              data-testid="sheet-power-switcher-trigger"
              aria-expanded={Boolean(powerSwitcherOpen)}
              aria-haspopup="listbox"
              aria-label={`Switch nation (current: ${powerMeta.shortName})`}
              onClick={onTogglePowerSwitcher}
            >
              <span className={styles.powerCrestIcon}>
                <PowerFlag power={activePower} width={22} height={15} />
              </span>
              <span className={styles.macroSheetPower}>
                <span className={styles.powerSwitcherTitleRow}>
                  <span
                    className={styles.powerNameText}
                    data-testid="power-name-text"
                  >
                    {powerMeta.shortName}
                  </span>
                  <ChevronDown
                    size={14}
                    className={styles.powerSwitcherChevron}
                    data-open={powerSwitcherOpen ? 'true' : undefined}
                    aria-hidden="true"
                  />
                </span>
              </span>
            </button>
          ) : (
            <>
              <span className={styles.powerCrestIcon}>
                <PowerFlag power={activePower} width={24} height={16} />
              </span>
              <div className={styles.macroSheetPower}>
                <span
                  className={styles.powerNameText}
                  data-testid="power-name-text"
                >
                  {powerMeta.shortName}
                </span>
              </div>
            </>
          ))}
        <div className={styles.powerBannerActionsRight}>
          {!isClearingAll && statusBadge}
          {clearAllButton}
          {!isClearingAll && openingsButton}
          {!isClearingAll && drawButton}
          {!isClearingAll && hypotheticalButton}
        </div>
      </div>
    );
  }

  return (
    <div
      className={styles.powerBannerTop}
      data-clearing={isClearingAll ? 'true' : undefined}
    >
      {!isClearingAll && (
        <div className={styles.powerBannerMainCol}>
          <div
            className={styles.powerBannerTitle}
            data-testid="power-banner-title"
          >
            <span className={styles.powerCrestIcon}>
              <PowerFlag power={activePower} width={22} height={15} />
            </span>
            <span className={styles.powerNameText}>{powerMeta.shortName}</span>
          </div>
        </div>
      )}

      <div className={styles.powerBannerActionsRight}>
        {!isClearingAll && statusBadge}
        {clearAllButton}
        {!isClearingAll && openingsButton}
        {!isClearingAll && drawButton}
        {!isClearingAll && hypotheticalButton}
      </div>
    </div>
  );
};
