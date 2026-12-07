import type { ClockMode, TimerSettings } from '../types/diplomacy';
import { formatMinutes } from './timerHelpers';

/**
 * A match's pace as the new game page holds it (#436). Each mode keeps its own picks, so
 * switching between Live and Long-term and back loses nothing. `paceSettings` turns it into the
 * `TimerSettings` the server takes.
 */
export interface PaceDraft {
  mode: ClockMode;
  live: {
    /** Exactly three vote lengths in minutes, shortest first. */
    votes: number[];
    retreats: number;
    builds: number;
  };
  /** Whole days. */
  long: { orders: number; retreats: number; builds: number };
}

const DAY_MINUTES = 24 * 60;
const range = (from: number, to: number, step: number) =>
  Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);

/** The lengths the page offers; `services/game_setup.py` refuses anything else. */
export const LIVE_VOTE_CHOICES = range(10, 60, 5);
export const LIVE_VOTE_COUNT = 3;
export const LIVE_FIXED_CHOICES = range(5, 30, 5);
export const LONG_DAY_CHOICES = range(1, 7, 1);

/** How long a vote stays open, as in `TimerSettings`. The host can change it later. */
const VOTE_WINDOW_SECONDS = 60;

export function defaultPace(): PaceDraft {
  return {
    mode: 'long',
    live: { votes: [15, 20, 30], retreats: 5, builds: 5 },
    long: { orders: 3, retreats: 1, builds: 1 },
  };
}

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return !!raw && typeof raw === 'object' && !Array.isArray(raw);
}

const pick = (raw: unknown, choices: number[], fallback: number) =>
  typeof raw === 'number' && choices.includes(raw) ? raw : fallback;

/** A pace read back from storage, which a player can edit: anything not on offer is reset. */
export function sanitizePace(raw: unknown): PaceDraft {
  const base = defaultPace();
  if (!isRecord(raw)) return base;
  const mode =
    raw.mode === 'off' || raw.mode === 'live' || raw.mode === 'long'
      ? raw.mode
      : base.mode;
  const live = isRecord(raw.live) ? raw.live : {};
  const long = isRecord(raw.long) ? raw.long : {};
  const votes = Array.isArray(live.votes)
    ? [...new Set(live.votes)].filter(
        (m): m is number =>
          typeof m === 'number' && LIVE_VOTE_CHOICES.includes(m),
      )
    : [];
  return {
    mode,
    live: {
      votes:
        votes.length === LIVE_VOTE_COUNT
          ? votes.sort((a, b) => a - b)
          : base.live.votes,
      retreats: pick(live.retreats, LIVE_FIXED_CHOICES, base.live.retreats),
      builds: pick(live.builds, LIVE_FIXED_CHOICES, base.live.builds),
    },
    long: {
      orders: pick(long.orders, LONG_DAY_CHOICES, base.long.orders),
      retreats: pick(long.retreats, LONG_DAY_CHOICES, base.long.retreats),
      builds: pick(long.builds, LONG_DAY_CHOICES, base.long.builds),
    },
  };
}

/** Picks or drops a live vote length, keeping them in order. */
export function toggleVote(votes: number[], minutes: number): number[] {
  return votes.includes(minutes)
    ? votes.filter((m) => m !== minutes)
    : [...votes, minutes].sort((a, b) => a - b);
}

/** Why the pace cannot be used as it stands, or null. */
export function paceProblem(pace: PaceDraft): string | null {
  if (pace.mode === 'live' && pace.live.votes.length !== LIVE_VOTE_COUNT) {
    return `Pick ${LIVE_VOTE_COUNT} vote lengths for a live game.`;
  }
  return null;
}

/** The clock a new match is created with (`CreateGameRequest.clock`). */
export function paceSettings(pace: PaceDraft): TimerSettings {
  const days = (d: number) => d * DAY_MINUTES;
  const long = pace.mode === 'long';
  return {
    mode: pace.mode,
    vote_minutes: pace.live.votes,
    movement_minutes: days(pace.long.orders),
    retreat_minutes: long ? days(pace.long.retreats) : pace.live.retreats,
    adjustment_minutes: long ? days(pace.long.builds) : pace.live.builds,
    vote_window_seconds: VOTE_WINDOW_SECONDS,
  };
}

/** "1 day", "3 days". */
export const formatDays = (days: number) =>
  `${days} ${days === 1 ? 'day' : 'days'}`;

/** A length as a host set it: whole days as "3 days", anything else as `formatMinutes`. */
const formatLength = (minutes: number) =>
  minutes % DAY_MINUTES === 0
    ? formatDays(minutes / DAY_MINUTES)
    : formatMinutes(minutes);

/** A match's pace in a line, for At a glance and the waiting room. */
export function describePace(settings: TimerSettings | null | undefined): {
  label: string;
  detail: string;
} {
  const mode = settings?.mode ?? 'live';
  if (!settings || mode === 'off') {
    return {
      label: 'No clock',
      detail:
        'Turns resolve once everyone is ready. The host can start a clock later.',
    };
  }
  const retreats = formatLength(settings.retreat_minutes);
  const builds = formatLength(settings.adjustment_minutes);
  if (mode === 'long') {
    return {
      label: 'Long-term',
      detail: `Orders ${formatLength(settings.movement_minutes)}, Retreats ${retreats}, Builds ${builds}. Players can ask for another day or a pause.`,
    };
  }
  const votes = settings.vote_minutes.map(formatMinutes).join(', ');
  return {
    label: 'Live',
    detail: `Players vote on ${votes} or pause each turn. Retreats ${retreats}, Builds ${builds}.`,
  };
}
