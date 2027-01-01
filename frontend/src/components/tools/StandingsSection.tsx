import { AlertTriangle, CheckCircle2, Flag, Mail } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { useMatchRules } from '../../hooks/useMatchRules';
import { usePressState } from '../../hooks/usePress';
import { pressStore } from '../../lib/pressStore';
import { getPowerMeta } from '../../map/mapPackStore';
import type { Power } from '../../types/diplomacy';
import { buildChannels, threadKey } from '../../utils/pressHelpers';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { CountBadge } from '../ui/CountBadge';
import { PowerFlag } from '../ui/PowerFlag';
import styles from './StandingsSection.module.css';
import type { ToolsSidebarProps } from './toolsSidebarProps';
import { useStandingsSort } from './useStandingsSort';

export type StandingsSectionProps = Pick<
  ToolsSidebarProps,
  | 'activePower'
  | 'onSelectPower'
  | 'ownership'
  | 'units'
  | 'finalizedPowers'
  | 'readyPowers'
  | 'surrenderedPowers'
  | 'issues'
  | 'isMultiplayer'
  | 'participants'
  | 'showAllMoves'
  | 'onChangeShowAllMoves'
  | 'sandboxMode'
  | 'viewingHistory'
  | 'adminOverrideActive'
  | 'pressPower'
  | 'standingsSort'
> & {
  /** Phone drawer only: clicking a country envelope ensures it is selected and opens Press. */
  onPressPick?: () => void;
  /** Omit the `CollapsibleSection` wrapper and header (used by Display Settings preview). */
  bare?: boolean;
};

export const StandingsSection: React.FC<StandingsSectionProps> = ({
  activePower,
  ownership,
  units,
  finalizedPowers,
  readyPowers = [],
  surrenderedPowers = [],
  issues,
  isMultiplayer = false,
  participants,
  sandboxMode,
  viewingHistory = false,
  adminOverrideActive = false,
  pressPower,
  standingsSort = 'score',
  onPressPick,
  bare = false,
}) => {
  const { endYear } = useMatchRules();
  const { displayedPowers } = useStandingsSort(ownership, units, standingsSort);

  // Press: each other country's row has a letter button that picks it as a recipient, with
  // the unread count of the player's one-to-one thread with that country.
  const press = usePressState();
  const pressOn = pressPower !== undefined && press.power === pressPower;
  const unreadByThread = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!pressOn || !pressPower) return counts;
    for (const channel of buildChannels(
      press.messages,
      pressPower,
      press.lastRead,
    )) {
      counts[channel.key] = channel.unread;
    }
    return counts;
  }, [pressOn, pressPower, press.messages, press.lastRead]);

  const list = (
    <div className={styles.powersStandingList}>
      {displayedPowers.map(
        ({ power: pwr, rank, scCount: scs, unitCount: un }) => {
          const meta = getPowerMeta(pwr);
          const isSelected = pwr === activePower;
          const isFinal = finalizedPowers.includes(pwr);
          const isReady = readyPowers.includes(pwr);
          const isSurr = surrenderedPowers.includes(pwr);
          const canSeePowerIssues =
            isSelected || sandboxMode || adminOverrideActive;
          const pwrIssues = canSeePowerIssues
            ? issues.filter((i) => i.power === pwr && i.severity !== 'info')
            : [];
          const occupant = participants?.[pwr];
          const playerName =
            occupant?.display_name ||
            (isMultiplayer && !occupant ? 'Open' : undefined);

          return (
            <div
              key={pwr}
              data-testid="power-standing-card"
              data-power={pwr}
              data-selected={isSelected ? 'true' : undefined}
              className={styles.powerStandingCard}
              title={
                viewingHistory || !isMultiplayer
                  ? `${meta.name}${playerName ? ` (${playerName})` : ''}`
                  : `${meta.name}${playerName ? ` (${playerName})` : ''}: ${isFinal ? 'Orders Finalized' : 'Drafting'}`
              }
              style={{
                borderLeftColor: meta.color,
                background: isSelected
                  ? `color-mix(in srgb, ${meta.uiColor} 16%, transparent)`
                  : undefined,
              }}
            >
              <div className={styles.powerCardLeft}>
                {rank !== null && (
                  <span
                    className={styles.powerCardRank}
                    data-testid="power-rank"
                    title={`Rank ${rank}`}
                  >
                    {rank}
                  </span>
                )}
                <span className={styles.powerCardCrest}>
                  <PowerFlag power={pwr} width={20} height={14} />
                </span>
                <div className={styles.powerCardInfo}>
                  <div className={styles.powerCardName}>
                    <strong>{meta.shortName}</strong>
                    {playerName && (
                      <span
                        className={styles.powerCardPlayer}
                        title={`Player: ${playerName}`}
                      >
                        ({playerName})
                      </span>
                    )}
                  </div>
                  <div
                    className={styles.powerCardMetrics}
                    data-testid="power-card-metrics"
                  >
                    <span>{scs} SC</span>
                    <span className={styles.metricDot}>•</span>
                    <span>{un} Units</span>
                  </div>
                </div>
              </div>

              <div className={styles.powerCardStatus}>
                {isSurr ? (
                  <span
                    className={styles.miniStatusTag}
                    data-status="surrendered"
                    title="Civil Disorder"
                  >
                    <Flag size={10} /> CD
                  </span>
                ) : isFinal || isReady ? (
                  <span
                    className={styles.miniStatusTag}
                    data-status={isFinal ? 'finalized' : 'ready'}
                    data-testid={isReady ? 'standings-ready-check' : undefined}
                    title={
                      isFinal && isReady
                        ? 'Finalized & Ready'
                        : isReady
                          ? 'Ready to resume'
                          : 'Finalized'
                    }
                  >
                    <CheckCircle2 size={11} />
                  </span>
                ) : pwrIssues.length > 0 ? (
                  <span
                    className={styles.miniStatusTag}
                    data-status="warning"
                    title={`${pwrIssues.length} order ${pwrIssues.length === 1 ? 'problem' : 'problems'}`}
                  >
                    {pwrIssues.length}
                    <AlertTriangle size={10} />
                  </span>
                ) : null}
                {pressOn && pressPower && pwr !== pressPower && (
                  <PressPickButton
                    power={pwr}
                    name={meta.shortName}
                    picked={press.recipients.includes(pwr)}
                    vacant={participants !== undefined && !occupant}
                    unread={unreadByThread[threadKey([pressPower, pwr])] ?? 0}
                    onPressPick={onPressPick}
                  />
                )}
              </div>
            </div>
          );
        },
      )}
    </div>
  );

  if (bare) return list;

  return (
    <CollapsibleSection title="Diplomatic Standing" collapsible={false}>
      {endYear !== null && (
        <p className={styles.endYearNote} data-testid="end-year-note">
          Final year: {endYear}. Most centers wins.
        </p>
      )}
      {list}
    </CollapsibleSection>
  );
};

/** The letter button on a standings row: lit while that country is a recipient. */
const PressPickButton: React.FC<{
  power: Power;
  name: string;
  picked: boolean;
  /** Nobody holds the seat, so there is nobody to write to. */
  vacant: boolean;
  unread: number;
  onPressPick?: () => void;
}> = ({ power, name, picked, vacant, unread, onPressPick }) => {
  const label = vacant
    ? `${name} has no player to write to`
    : onPressPick
      ? `Write to ${name}`
      : picked
        ? `Stop sending privately to ${name}`
        : `Send privately to ${name}`;
  return (
    <button
      type="button"
      className={styles.pressPickBtn}
      data-testid={`press-recipient-${power}`}
      data-active={picked ? 'true' : undefined}
      aria-pressed={picked}
      aria-label={unread ? `${label}, ${unread} unread` : label}
      title={label}
      disabled={vacant && !picked}
      onClick={(e) => {
        // The row itself selects a power in the sandbox.
        e.stopPropagation();
        if (onPressPick) {
          if (!picked) pressStore.toggleRecipient(power);
          onPressPick();
          return;
        }
        pressStore.toggleRecipient(power);
      }}
    >
      <Mail size={13} aria-hidden="true" />
      <CountBadge
        count={unread}
        max={9}
        placement="floating"
        size="xs"
        testId="press-pick-unread"
      />
    </button>
  );
};
