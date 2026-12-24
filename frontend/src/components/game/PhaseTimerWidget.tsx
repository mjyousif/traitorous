import { Check, ChevronUp, Pause, Play, Plus, Users } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type {
  ClockMode,
  PhaseTimer,
  Power,
  TimerChoice,
} from '../../types/diplomacy';
import type { ConsensusStatusInfo } from '../../utils/orderHelpers';
import { formatPowerList } from '../../utils/powerHelpers';
import {
  clockPillLabel,
  countVotes,
  formatDeadline,
  formatMinutes,
  LONG_CLOCK_SECONDS,
  powersNotReady,
  powersYetToVote,
  timerOptions,
} from '../../utils/timerHelpers';
import { ToggleButton } from '../ui/ToggleButton';
import styles from './PhaseTimerWidget.module.css';

/** Classic 1901 pocketwatch icon in Lucide's 24x24 2px-stroke style. */
export function PocketWatchIcon({
  size = 14,
  ...rest
}: { size?: number } & React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M12 10v3.5l2.2 1.4" />
      <path d="M12 6V4" />
      <circle cx="12" cy="2.8" r="1.3" />
      <path d="M17.3 8.2l1.2-1.2" />
    </svg>
  );
}

export interface PhaseTimerWidgetProps {
  timer: PhaseTimer | null;
  /** The match's pace (#436): a long-term game adds a day at a time and pauses by request. */
  clockMode?: ClockMode;
  seatPower: Power | null; // The claimed seat; null for someone only watching
  isHost: boolean;
  hypothetical: boolean;
  onStart: () => void;
  onVote: (choice: TimerChoice) => void;
  onExtend: (active: boolean) => void;
  /** Asks to pause a long-term game's running clock, or withdraws the ask. */
  onPause?: (active: boolean) => void;
  onReady: (active: boolean) => void;
  onExpire?: () => void;
  /** Shown in place of active controls when the game is not in an active multiplayer match. */
  inactiveReason?: string;
  /** Multiplayer resolution / consensus progress shown inside the expanded turn clock. */
  consensusInfo?: ConsensusStatusInfo;
  /** Phone: start as a small pill at the top of the map, and open the full widget on a tap. */
  compact?: boolean;
  /**
   * A countdown the caller is already running. The widget then shows it, starts none of its own
   * and leaves `onExpire` to the caller.
   */
  countdownSeconds?: number | null;
}

const LOW_TIME_SECONDS = 60;
const EXPIRED_RETRY_BASE_MS = 1000;
const EXPIRED_RETRY_MAX_MS = 5000;

/** Counts down from what the server last reported, so a wrong device clock cannot matter. */
export function useCountdown(
  remainingSeconds: number | null | undefined,
  onExpire?: () => void,
): number | null {
  const [seconds, setSeconds] = useState<number | null>(
    remainingSeconds ?? null,
  );
  const expiredRef = useRef(false);
  // Kept in a ref so a new callback identity never restarts the countdown
  // from a server value that may be minutes old.
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    expiredRef.current = false;
    if (remainingSeconds === null || remainingSeconds === undefined) {
      setSeconds(null);
      return;
    }
    const receivedAt = performance.now();
    let retryTimeout: number | null = null;
    let retryDelayMs = EXPIRED_RETRY_BASE_MS;

    const scheduleRetry = () => {
      retryTimeout = window.setTimeout(() => {
        onExpireRef.current?.();
        retryDelayMs = Math.min(EXPIRED_RETRY_MAX_MS, retryDelayMs * 2);
        scheduleRetry();
      }, retryDelayMs);
    };

    const tick = () => {
      const rem = Math.max(
        0,
        remainingSeconds - (performance.now() - receivedAt) / 1000,
      );
      setSeconds(rem);
      if (rem <= 0 && !expiredRef.current) {
        expiredRef.current = true;
        onExpireRef.current?.();
        scheduleRetry();
      }
    };
    tick();
    const interval = window.setInterval(tick, 250);
    return () => {
      window.clearInterval(interval);
      if (retryTimeout !== null) {
        window.clearTimeout(retryTimeout);
      }
    };
  }, [remainingSeconds]);

  return seconds;
}

export const PhaseTimerWidget: React.FC<PhaseTimerWidgetProps> = ({
  timer,
  clockMode = 'live',
  seatPower,
  isHost,
  hypothetical,
  onStart,
  onVote,
  onExtend,
  onPause,
  onReady,
  onExpire,
  inactiveReason,
  consensusInfo,
  compact = false,
  countdownSeconds,
}) => {
  const shared = countdownSeconds !== undefined;
  const ownSeconds = useCountdown(
    shared ? null : timer?.remaining_seconds,
    shared ? undefined : onExpire,
  );
  const seconds = shared ? countdownSeconds : ownSeconds;
  const [expanded, setExpanded] = useState(false);
  const isPlayer = !!timer && !!seatPower && timer.players.includes(seatPower);
  const longTerm = clockMode === 'long';
  const lowTime =
    timer?.stage === 'running' &&
    seconds !== null &&
    seconds <= LOW_TIME_SECONDS;

  const renderBody = () => {
    if (inactiveReason) {
      return (
        <>
          <div className={styles.phaseTimerTitle}>
            <PocketWatchIcon size={14} /> Turn Clock
          </div>
          <p className={styles.phaseTimerNote}>{inactiveReason}</p>
        </>
      );
    }

    if (!timer) {
      return (
        <>
          <div className={styles.phaseTimerTitle}>
            <PocketWatchIcon size={14} /> Turn Clock
          </div>
          {isHost ? (
            <button
              type="button"
              className={styles.phaseTimerStart}
              data-testid="btn-timer-start"
              onClick={onStart}
            >
              <Play size={13} /> Start First Vote
            </button>
          ) : (
            <p className={styles.phaseTimerNote}>
              Waiting for the host to start the clock.
            </p>
          )}
        </>
      );
    }

    if (timer.stage === 'voting') {
      const pending = powersYetToVote(timer);
      const myVote = seatPower ? timer.votes[seatPower] : undefined;
      return (
        <>
          <p className={styles.phaseTimerNote}>
            Vote on how long this turn should last:
          </p>
          <div className={styles.phaseTimerOptions}>
            {timerOptions(timer).map(({ choice, label }) => (
              <ToggleButton
                key={choice}
                className={styles.phaseTimerToggle}
                active={myVote === choice}
                disabled={!isPlayer}
                onClick={() => onVote(choice)}
              >
                <span>{label}</span>
                <strong>{countVotes(timer, choice)}</strong>
              </ToggleButton>
            ))}
          </div>
          <p className={styles.phaseTimerNote}>
            <strong>Yet to vote:</strong> {formatPowerList(pending)}
          </p>
        </>
      );
    }

    if (timer.stage === 'paused' && timer.host_paused) {
      return (
        <>
          <div className={styles.phaseTimerTitle}>
            <Pause size={14} /> Paused by the Host
          </div>
          <p className={styles.phaseTimerNote}>
            Only the host can resume the clock. You can still write and finalize
            orders.
          </p>
        </>
      );
    }

    if (timer.stage === 'paused') {
      const pending = powersNotReady(timer);
      const amReady = !!seatPower && timer.ready_powers.includes(seatPower);
      return (
        <>
          <div className={styles.phaseTimerTitle}>
            <Pause size={14} /> Game Paused
          </div>
          {isPlayer && (
            <ToggleButton
              className={styles.phaseTimerToggle}
              data-testid="btn-timer-ready"
              active={amReady}
              onClick={() => onReady(!amReady)}
            >
              {amReady ? 'Ready: Click to Undo' : 'Ready Up'}
            </ToggleButton>
          )}
          <p className={styles.phaseTimerNote}>
            <strong>
              Ready {timer.ready_powers.length}/{timer.players.length}.
            </strong>{' '}
            Waiting on: {formatPowerList(pending)}.{' '}
            {longTerm && timer.seconds_left
              ? `Once everyone is ready, the clock picks up with the ${formatMinutes(Math.max(1, Math.round(timer.seconds_left / 60)))} it had left.`
              : 'A new vote opens once everyone is ready.'}
          </p>
        </>
      );
    }

    const askedForMore =
      !!seatPower && timer.extend_requests.includes(seatPower);
    const askedToPause =
      !!seatPower && (timer.pause_requests ?? []).includes(seatPower);
    // What a player may ask of a running clock: more time, and in a long-term game a pause.
    const requests = [
      {
        key: 'extend',
        icon: <Plus size={13} />,
        label: longTerm ? '1 Day' : '5 Minutes',
        asked: askedForMore,
        count: timer.extend_requests.length,
        title: undefined,
        onToggle: onExtend,
      },
      ...(longTerm && onPause
        ? [
            {
              key: 'pause',
              icon: <Pause size={13} />,
              label: 'Pause',
              asked: askedToPause,
              count: (timer.pause_requests ?? []).length,
              title:
                'Stops the clock with its time kept. It picks up again once everyone with units is ready.',
              onToggle: onPause,
            },
          ]
        : []),
    ];
    // Over a day out, say when it ends; a ticking clock only matters in the last day.
    const farOff = seconds !== null && seconds > LONG_CLOCK_SECONDS;
    return (
      <>
        {farOff ? (
          <>
            <div className={styles.phaseTimerTitle}>
              <PocketWatchIcon size={14} />{' '}
              {`Ends ${formatDeadline(new Date(Date.now() + seconds * 1000))}`}
            </div>
            <p className={styles.phaseTimerNote}>
              {`${formatMinutes(Math.max(1, Math.round(seconds / 60)))} left`}
            </p>
          </>
        ) : (
          isPlayer && (
            <p className={styles.phaseTimerNote}>
              {longTerm
                ? 'Need more time? Ask for another day:'
                : 'Need more time? Vote to add 5 minutes:'}
            </p>
          )
        )}
        {isPlayer
          ? requests.map((r) => (
              <ToggleButton
                key={r.key}
                className={styles.phaseTimerToggle}
                data-testid={`btn-timer-${r.key}`}
                active={r.asked}
                title={r.asked ? 'Click to withdraw your request' : r.title}
                onClick={() => r.onToggle(!r.asked)}
              >
                {r.asked ? <Check size={13} aria-hidden="true" /> : r.icon}{' '}
                {r.label} ({r.count}/{timer.extensions_needed})
                {r.asked ? ' · Undo' : ''}
              </ToggleButton>
            ))
          : !farOff && (
              <p className={styles.phaseTimerNote}>Clock is running.</p>
            )}
      </>
    );
  };

  if (compact && !expanded) {
    const Icon = timer?.stage === 'paused' ? Pause : PocketWatchIcon;
    return (
      <button
        type="button"
        data-testid="phase-timer-pill"
        className={styles.phaseTimerPill}
        data-low={lowTime ? 'true' : undefined}
        aria-label={`Turn clock: ${clockPillLabel(timer, seconds, isHost)}. Show details.`}
        aria-expanded={false}
        onClick={() => setExpanded(true)}
      >
        <Icon size={14} />
        <span role="timer">{clockPillLabel(timer, seconds, isHost)}</span>
        {hypothetical && timer && (
          <span
            className={styles.phaseTimerPillDot}
            data-testid="phase-timer-pill-dot"
            aria-hidden="true"
          />
        )}
      </button>
    );
  }

  return (
    <aside
      className={styles.phaseTimerWidget}
      data-testid="phase-timer-widget"
      data-low={lowTime ? 'true' : undefined}
      aria-label="Turn clock"
    >
      {compact && (
        <button
          type="button"
          data-testid="phase-timer-collapse"
          className={styles.phaseTimerCollapse}
          aria-label="Hide turn clock"
          aria-expanded={true}
          onClick={() => setExpanded(false)}
        >
          <ChevronUp size={18} />
        </button>
      )}
      {consensusInfo && timer?.stage !== 'voting' && (
        <div
          className={styles.phaseTimerConsensus}
          data-testid="mp-resolution-controls"
          data-waiting={consensusInfo.isWaitingForPlayers ? 'true' : undefined}
        >
          <div className={styles.phaseTimerConsensusHeader}>
            {consensusInfo.isWaitingForPlayers && (
              <Users size={13} aria-hidden="true" />
            )}
            <span data-testid="consensus-title">{consensusInfo.title}</span>
          </div>
          <p className={styles.phaseTimerNote} data-testid="mp-consensus-desc">
            {consensusInfo.description}
          </p>
        </div>
      )}
      {renderBody()}
      {hypothetical && timer && (
        <p className={`${styles.phaseTimerNote} ${styles.phaseTimerWarning}`}>
          The real clock is still running. When it ends, the turn resolves with
          your saved live orders — exit Hypothetical Mode to change them.
        </p>
      )}
    </aside>
  );
};
