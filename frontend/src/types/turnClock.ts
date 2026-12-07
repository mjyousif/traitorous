import type { Power } from './diplomacy';

export type TimerStage = 'voting' | 'running' | 'paused';

/** A vote on a phase's length: a number of minutes the vote offers ('15'), or 'pause'. */
export type TimerChoice = `${number}` | 'pause';

/**
 * A match's pace (#436). `off`: no clock until the host starts one (it then runs as live).
 * `live`: players vote on each movement phase's length. `long`: every phase runs a set
 * length of whole days, with no vote.
 */
export type ClockMode = 'off' | 'live' | 'long';

/** A match's pace and clock lengths. The host's changes apply from the next vote or phase. */
export interface TimerSettings {
  mode: ClockMode;
  vote_minutes: number[]; // 1 to 3 distinct lengths, shortest first
  movement_minutes: number; // Orders, in a long-term game only
  retreat_minutes: number;
  adjustment_minutes: number;
  vote_window_seconds: number;
}

export interface PhaseTimer {
  stage: TimerStage;
  deadline: number | null; // Unix seconds; count down from remaining_seconds instead
  minutes: number | null;
  players: Power[];
  votes: Partial<Record<Power, TimerChoice>>;
  /** The lengths this vote offers, copied from the match's settings when it opened. */
  vote_minutes: number[];
  /** Paused by the host: players cannot ready up out of it, only the host resumes. */
  host_paused: boolean;
  extend_requests: Power[];
  /** Players asking to pause a long-term game's running clock. */
  pause_requests: Power[];
  ready_powers: Power[];
  /** What a paused long-term clock had left, given back when it resumes. */
  seconds_left: number | null;
  remaining_seconds: number | null;
  extensions_needed: number;
}
