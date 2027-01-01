import type { Power, TimerSettings } from './diplomacy';

/** Which press players may send while the match is in play (`GameRules.press`). */
export type PressRule = 'full' | 'public' | 'none' | 'quiet';

/** When the host's Start button in the waiting room unlocks (`GameRules.start_unlock`). */
export type StartUnlock = 'two_players' | 'full';

/** How players get their countries (`GameRules.assignment`): picked, or drawn at Start (#318). */
export type Assignment = 'choose' | 'random';

/** Which units each country starts with (`GameRules.starting_forces`, #293). */
export type StartingForces = 'standard' | 'choose';

/**
 * The options a host picks on the new game page (`backend/domain/game_rules.py`). They are fixed
 * when the match is created. Every option's default is how games played before it existed, so a
 * match saved without one reads as a classic game; `gameOptions/` holds each option's control.
 */
export interface GameRules {
  press: PressRule;
  start_unlock: StartUnlock;
  /** `random`: players sign up to a pool and Start draws the countries; Start needs a full pool. */
  assignment: Assignment;
  /**
   * Countries left out of the match (#551): no units, neutral home centers, no seat. Empty plays
   * every country. Lists of countries in a match go through `usePowersInPlay` / `powersInPlay`.
   */
  inactive_powers: Power[];
  /**
   * `choose`: the board starts empty in a Setup turn (Winter Adjustments the year before the
   * map's start), where each player builds an army or fleet in each home center or waives it.
   */
  starting_forces: StartingForces;
  /**
   * The last year played, or null to play until someone wins. The game ends after that year's
   * Fall turn and retreats: the most centers win, and a tie is a shared draw.
   */
  end_year: number | null;
}

/** `POST /api/games` (`CreateGameRequest` in `backend/domain/requests.py`). */
export interface CreateGameRequest {
  name: string;
  map_id?: string;
  /** The host's country; left out when the countries are drawn at Start. */
  creator_power?: Power;
  user_id?: string;
  display_name?: string | null;
  is_private?: boolean;
  passcode?: string | null;
  /** The pace (#436); omitted, the match has no clock until the host starts one. */
  clock?: TimerSettings;
  /** The options picked on the new game page; omitted, a classic game. */
  rules?: GameRules;
}
