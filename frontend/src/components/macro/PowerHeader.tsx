import { ChevronDown, Eye, Flag, Handshake } from 'lucide-react';
import type React from 'react';
import { useMatchRules } from '../../hooks/useMatchRules';
import { getPowerMeta } from '../../map/mapPackStore';
import type {
  Power,
  ProvinceInfo,
  ValidationIssue,
} from '../../types/diplomacy';
import type { UnitLoss } from '../../types/unitLoss';
import type { OrderProgress } from '../../utils/orderProgress';
import { describeLoss } from '../../utils/unitLosses';
import { IconButton } from '../ui/IconButton';
import { PowerFlag } from '../ui/PowerFlag';
import { Spinner } from '../ui/Spinner';
import styles from './PowerHeader.module.css';

export { HistoryFilterSection, HistoryLockBar } from './HistoryLockBar';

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

/** What a power with disbands to make is told, before and after it finalizes. */
function disbandText(needed: number, picked: number, isFinalized: boolean) {
  const left = needed - picked;
  if (isFinalized && left > 0) {
    return `The game will disband ${left} more unit${left > 1 ? 's' : ''} for you, farthest from home first. Unlock to choose.`;
  }
  return `Disband ${needed} unit${needed > 1 ? 's' : ''} (${picked}/${needed} selected).`;
}

/**
 * What the last turn cost this power without its say, then what the phase asks of it: winter
 * builds or disbands, or the retreat count.
 */
export const PhaseContext: React.FC<{
  activePower: Power;
  progress: OrderProgress;
  isAdjustmentPhase: boolean;
  isRetreatPhase: boolean;
  isFinalized?: boolean;
  losses?: UnitLoss[];
  provinces?: Record<string, ProvinceInfo>;
}> = ({
  activePower,
  progress,
  isAdjustmentPhase,
  isRetreatPhase,
  isFinalized = false,
  losses = [],
  provinces,
}) => {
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
  const { setupTurn } = useMatchRules();
  // The server lowers the build count to the open home centres, so a build with nowhere to go
  // shows only as more centres than units (#986).
  const blockedBuilds =
    buildHomes.length === 0
      ? scCountByPower[activePower] - myActiveFieldUnits.length
      : 0;
  return (
    <>
      {losses.length > 0 && (
        <div
          className={styles.macroPhaseContextBox}
          data-testid="unit-loss-notice"
          data-phase="loss"
        >
          <strong>{losses.length > 1 ? 'UNITS LOST:' : 'UNIT LOST:'}</strong>
          {losses.map((loss) => (
            <div key={`${loss.phase}-${loss.province}-${loss.unit_type}`}>
              {describeLoss(loss, provinces)}
            </div>
          ))}
        </div>
      )}
      {isAdjustmentPhase && setupTurn && (
        <div
          className={styles.macroPhaseContextBox}
          data-testid="macro-phase-context-box"
          data-phase="setup"
        >
          <strong>SETUP:</strong>{' '}
          {`Pick a unit for each home centre, or leave one empty (${assignedBuildsCount}/${maxAllowedBuilds} assigned). A centre left unpicked gets its usual unit.`}
        </div>
      )}
      {isAdjustmentPhase && !setupTurn && (
        <div
          className={styles.macroPhaseContextBox}
          data-testid="macro-phase-context-box"
          data-phase="adjustment"
          data-urgency={
            buildCount < 0 && assignedDisbandsCount < neededDisbands
              ? 'disband'
              : undefined
          }
        >
          <strong>
            {buildCount < 0 && assignedDisbandsCount < neededDisbands
              ? 'DISBAND REQUIRED:'
              : 'WINTER ADJUSTMENTS:'}
          </strong>{' '}
          {buildCount > 0 && buildHomes.length > 0
            ? `Build up to ${maxAllowedBuilds} unit${maxAllowedBuilds > 1 ? 's' : ''} in open home centers (${assignedBuildsCount}/${maxAllowedBuilds} assigned).`
            : buildCount >= 0 && blockedBuilds > 0
              ? `You are owed ${blockedBuilds} build${blockedBuilds > 1 ? 's' : ''}, but have no open home center to build in.`
              : buildCount < 0
                ? disbandText(
                    neededDisbands,
                    assignedDisbandsCount,
                    isFinalized,
                  )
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

/** Handshake icon button in the power header to propose a draw or inspect an active proposal. */
export const DrawButton: React.FC<{
  hasProposal: boolean;
  compact: boolean;
  buttonRef?: React.Ref<HTMLButtonElement>;
  onClick: () => void;
}> = ({ hasProposal, compact, buttonRef, onClick }) => (
  <IconButton
    ref={buttonRef}
    tone={hasProposal ? 'warning' : 'info'}
    size={compact ? 'sm' : 'md'}
    data-testid="draw-propose-btn"
    data-proposed={hasProposal ? 'true' : undefined}
    aria-label={hasProposal ? 'View draw proposal' : 'Propose draw'}
    title={hasProposal ? 'Draw proposed — click to respond' : 'Propose draw'}
    onClick={onClick}
  >
    <Handshake size={compact ? 13 : 14} aria-hidden="true" />
  </IconButton>
);

/** Eye toggle button for entering/exiting Hypothetical Mode in multiplayer. */
export const HypotheticalButton: React.FC<{
  sandboxMode: boolean;
  togglingSandbox: boolean;
  compact: boolean;
  buttonRef?: React.Ref<HTMLButtonElement>;
  onToggle: () => void;
}> = ({ sandboxMode, togglingSandbox, compact, buttonRef, onToggle }) => (
  <IconButton
    ref={buttonRef}
    tone="success"
    size={compact ? 'sm' : 'md'}
    data-testid="btn-toggle-sandbox"
    pressed={sandboxMode}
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
    disabled={togglingSandbox}
    onClick={onToggle}
  >
    {togglingSandbox ? (
      <Spinner size={compact ? 13 : 14} />
    ) : (
      <Eye size={compact ? 13 : 14} aria-hidden="true" />
    )}
  </IconButton>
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
