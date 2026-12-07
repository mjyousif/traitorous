import type { PhaseTimer, TimerSettings } from '../types/diplomacy';
import { formatMinutes } from './timerHelpers';

/** A new match's clock lengths, before the host changes any. Mirrors `TimerSettings` defaults. */
export const DEFAULT_TIMER_SETTINGS: TimerSettings = {
  mode: 'live',
  vote_minutes: [15, 20, 30],
  movement_minutes: 3 * 24 * 60,
  retreat_minutes: 5,
  adjustment_minutes: 5,
  vote_window_seconds: 60,
};

export const MAX_CLOCK_MINUTES = 30 * 24 * 60;

/** A wall-clock time as the host reads it, e.g. "21:30" today or "Fri 21:30" later. */
export function formatEndTime(at: Date, now: Date = new Date()): string {
  const time = at.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (at.toDateString() === now.toDateString()) return time;
  const day = at.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  return `${day} ${time}`;
}

/** When the clock runs out, from the seconds the server said were left when it sent it. */
export function clockEndsAt(
  timer: PhaseTimer,
  receivedAt: number = Date.now(),
): Date | null {
  if (timer.remaining_seconds === null || timer.remaining_seconds === undefined)
    return null;
  return new Date(receivedAt + timer.remaining_seconds * 1000);
}

/** One line on what the clock is doing, for the host's Turn Clock section. */
export function adminClockStatus(
  timer: PhaseTimer | null | undefined,
  receivedAt: number = Date.now(),
): string {
  if (!timer) return 'Off. The match is untimed.';
  const ends = clockEndsAt(timer, receivedAt);
  const at = ends ? formatEndTime(ends, new Date(receivedAt)) : null;
  if (timer.stage === 'voting')
    return `Players are voting on the phase length until ${at}.`;
  if (timer.stage === 'running') {
    const left = Math.max(1, Math.round((timer.remaining_seconds ?? 0) / 60));
    return `Running: runs out at ${at} (${formatMinutes(left)} left).`;
  }
  if (timer.host_paused) return 'Paused by you. Only you can resume it.';
  return `Paused by the players' vote: ${timer.ready_powers.length}/${timer.players.length} ready.`;
}

/** The value a `datetime-local` input takes for a time in the browser's own zone. */
export function toLocalInputValue(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/** The host's Clock Lengths form, as `ClockLengthsSection` holds it. */
export interface ClockLengthsForm {
  /** Live or long-term; a match with no clock is set as live, which is how its clock would run. */
  mode: 'live' | 'long';
  voteMinutes: (number | null)[];
  /** Orders, in a long-term game. */
  movementMinutes: number | null;
  retreatMinutes: number | null;
  adjustmentMinutes: number | null;
  voteWindowSeconds: string;
}

/**
 * Reads the host's lengths form. Vote options turned Off are dropped. Returns an error message
 * instead when the lengths would be refused. A long-term game has no vote, so its vote lengths
 * and window are only checked in a live one (a bad set is replaced by the defaults).
 */
export function parseTimerSettings(
  form: ClockLengthsForm,
): TimerSettings | string {
  const inRange = (m: number | null) =>
    m !== null && Number.isInteger(m) && m >= 1 && m <= MAX_CLOCK_MINUTES;
  const live = form.mode === 'live';
  let vote = form.voteMinutes.filter((m): m is number => m !== null);
  const voteOk =
    vote.length > 0 &&
    vote.every(inRange) &&
    new Set(vote).size === vote.length;
  if (live) {
    if (vote.length === 0) return 'Give the vote at least one length.';
    if (!vote.every(inRange))
      return 'Each vote length must be 1 minute to 30 days.';
    if (!voteOk) return 'Vote lengths must all be different.';
  } else if (!voteOk) {
    vote = DEFAULT_TIMER_SETTINGS.vote_minutes;
  }
  if (!live && !inRange(form.movementMinutes))
    return 'Orders need 1 minute to 30 days.';
  if (!inRange(form.retreatMinutes))
    return 'Retreats need 1 minute to 30 days.';
  if (!inRange(form.adjustmentMinutes))
    return 'Builds need 1 minute to 30 days.';
  const raw = form.voteWindowSeconds.trim();
  let window = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!(window >= 15 && window <= 3600)) {
    if (live) return 'A vote must last 15 to 3600 seconds.';
    window = DEFAULT_TIMER_SETTINGS.vote_window_seconds;
  }
  return {
    mode: form.mode,
    vote_minutes: [...vote].sort((a, b) => a - b),
    movement_minutes: inRange(form.movementMinutes)
      ? (form.movementMinutes as number)
      : DEFAULT_TIMER_SETTINGS.movement_minutes,
    retreat_minutes: form.retreatMinutes as number,
    adjustment_minutes: form.adjustmentMinutes as number,
    vote_window_seconds: window,
  };
}
