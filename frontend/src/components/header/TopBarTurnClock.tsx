import { Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useDismissableLayer } from '../../hooks/useDismissableLayer';
import { formatClock } from '../../utils/timerHelpers';
import {
  PhaseTimerWidget,
  type PhaseTimerWidgetProps,
  PocketWatchIcon,
  useCountdown,
} from '../game/PhaseTimerWidget';
import styles from './TopBarTurnClock.module.css';

export type TopBarTurnClockProps = Omit<
  PhaseTimerWidgetProps,
  'compact' | 'countdownSeconds'
>;

/**
 * Compact top-bar turn clock trigger next to the season/year readout.
 * Shows "No clock", "Paused", "Ready" / "Ready Up", or the live countdown timer until clicked,
 * expanding into a dismissable popover with the full PhaseTimerWidget controls.
 */
export function TopBarTurnClock(props: TopBarTurnClockProps) {
  const { timer, seatPower, hypothetical, onReady, onExpire, inactiveReason } =
    props;
  const isVoting = !inactiveReason && timer?.stage === 'voting';
  const votingKey = isVoting && timer ? String(timer.deadline) : null;
  const [open, setOpen] = useState(isVoting);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const seconds = useCountdown(timer?.remaining_seconds, onExpire);

  const prevVotingKeyRef = useRef<string | null>(votingKey);
  useEffect(() => {
    if (votingKey !== prevVotingKeyRef.current) {
      setOpen(votingKey !== null);
      prevVotingKeyRef.current = votingKey;
    }
  }, [votingKey]);

  useDismissableLayer({
    open,
    rootRef,
    onDismiss: () => setOpen(false),
    restoreFocusRef: triggerRef,
  });

  const isRunning =
    !inactiveReason &&
    Boolean(timer) &&
    (timer?.stage === 'running' || timer?.stage === 'voting') &&
    seconds !== null;
  const lowTime =
    !inactiveReason &&
    (timer?.stage === 'running' || timer?.stage === 'voting') &&
    seconds !== null &&
    seconds <= 60;
  const urgentTime =
    !inactiveReason &&
    (timer?.stage === 'running' || timer?.stage === 'voting') &&
    seconds !== null &&
    seconds <= 10;
  const isPlayerPaused =
    !inactiveReason &&
    timer?.stage === 'paused' &&
    !timer.host_paused &&
    Boolean(seatPower && timer.players.includes(seatPower));
  const amReady =
    isPlayerPaused &&
    Boolean(seatPower && timer?.ready_powers.includes(seatPower));
  const isPausedClock = !inactiveReason && timer?.stage === 'paused';
  const label =
    isRunning && seconds !== null
      ? formatClock(seconds)
      : isPlayerPaused
        ? amReady
          ? 'Ready'
          : 'Ready Up'
        : isPausedClock
          ? 'Paused'
          : 'No clock';

  return (
    <div ref={rootRef} className={styles.root}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        data-testid="top-bar-timer-trigger"
        data-open={!isPlayerPaused && open ? 'true' : undefined}
        data-running={isRunning ? 'true' : undefined}
        data-low={lowTime ? 'true' : undefined}
        data-urgent={urgentTime ? 'true' : undefined}
        data-needs-ready={isPlayerPaused && !amReady ? 'true' : undefined}
        data-ready={amReady ? 'true' : undefined}
        aria-expanded={isPlayerPaused ? undefined : open}
        aria-haspopup={isPlayerPaused ? undefined : 'dialog'}
        aria-pressed={isPlayerPaused ? amReady : undefined}
        aria-label={`Turn clock: ${label}`}
        onClick={() => {
          if (isPlayerPaused) {
            onReady(!amReady);
            return;
          }
          setOpen((prev) => !prev);
        }}
      >
        {amReady ? (
          <Check
            size={13}
            aria-hidden="true"
            data-testid="top-bar-timer-check"
          />
        ) : !isPlayerPaused ? (
          <PocketWatchIcon
            size={13}
            aria-hidden="true"
            data-testid="top-bar-timer-clock"
          />
        ) : null}
        <span
          className={styles.label}
          data-running={isRunning ? 'true' : undefined}
        >
          {label}
        </span>
        {hypothetical && isRunning && (
          <span
            className={styles.dot}
            data-testid="top-bar-timer-dot"
            title="Real clock running behind Hypothetical Mode"
          />
        )}
      </button>

      {!isPlayerPaused && open && (
        <div
          className={styles.popover}
          role="dialog"
          aria-label="Turn Clock"
          data-testid="top-bar-timer-popover"
        >
          <PhaseTimerWidget
            {...props}
            compact={false}
            countdownSeconds={seconds}
          />
        </div>
      )}
    </div>
  );
}
