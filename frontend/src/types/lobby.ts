import type { Power } from './diplomacy';

/**
 * `MultiplayerGameSummary.status` (`backend/domain/game_state.py`). `pregame` is the waiting
 * room: players claim seats, but the board stays closed until the host starts the game.
 * `waiting` is a started game with fewer than two players.
 */
export type MatchStatus = 'pregame' | 'waiting' | 'active' | 'completed';

/** One public game in `GET /api/games/browse`. Players appear by display name only. */
export interface LobbyGameRow {
  game_id: string;
  name: string;
  map_id?: string;
  status: MatchStatus;
  season: string;
  year: number;
  phase: string;
  host_name: string;
  created_at: string;
  /** created_at until a phase has resolved. */
  last_moved_at: string;
  claimed_powers: Power[];
  open_powers: Power[];
  /** A waiting room whose countries are drawn at Start: its seats are places in a pool. */
  draw_pending?: boolean;
  /** The last year played, if the host set one. */
  end_year?: number | null;
}

export interface LobbyBrowsePage {
  games: LobbyGameRow[];
  total: number;
  page: number;
  page_size: number;
}
