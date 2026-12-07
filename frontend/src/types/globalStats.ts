import type { Power } from './diplomacy';

/**
 * The public Statistics page (`GET /api/stats/global`). Mirrors `GlobalStatsResponse` and its
 * rows in `backend/domain/global_stats.py`. Nothing here names a game or a player.
 */

export interface GlobalTotals {
  games: number;
  avg_phases: number;
  avg_movement_turns: number;
  avg_years: number;
  orders: number;
}

export interface CountryResultRow {
  power: Power;
  games: number;
  win_rate: number;
  /** Still on the board at the end: the winner and every survivor. */
  survival_rate: number;
  elimination_rate: number;
  surrender_rate: number;
  avg_final_scs: number;
  avg_peak_scs: number;
  avg_scs_captured: number;
  avg_game_years: number;
  /** Null when the power was never eliminated. */
  avg_eliminated_year: number | null;
}

export interface MoveRow {
  order: string;
  count: number;
  games: number;
}

export interface PowerSeasonMoves {
  power: Power;
  /** Season initial as the record keys it (`S`, `F`). */
  season: string;
  moves: MoveRow[];
}

export interface ProvinceRow {
  province: string;
  count: number;
  games: number;
}

export interface HotSpots {
  bounces: ProvinceRow[];
  captures: ProvinceRow[];
  dislodgements: ProvinceRow[];
}

/** One province's totals for the heatmap, over the games it saw any of them. */
export interface ProvinceHeat {
  province: string;
  bounces: number;
  captures: number;
  dislodgements: number;
  games: number;
}

export interface PairRow {
  from_power: Power;
  to_power: Power;
  count: number;
  games: number;
  per_game: number;
}

export interface Alliances {
  supports: PairRow[];
  attacks: PairRow[];
}

export interface OpeningRow {
  power: Power;
  orders: string[];
  /** Book names; several when two openings share the same orders, empty when off-book. */
  names: string[];
  games: number;
  play_rate: number;
  win_rate: number;
  avg_final_scs: number;
}

export interface OpeningsProgress {
  games_logged: number;
  games_needed: number;
}

export interface GlobalStatsResponse {
  map_id: string;
  games: number;
  /** Rows built from fewer games than this are hidden. */
  min_games: number;
  /** Null until `min_games` games are logged. */
  totals: GlobalTotals | null;
  countries: CountryResultRow[];
  common_moves: PowerSeasonMoves[];
  hot_spots: HotSpots;
  /** Every province with at least `min_games` games behind it, for the map view. */
  heatmap: ProvinceHeat[];
  alliances: Alliances;
  /** Null until `openings_progress.games_needed` games are logged. */
  openings: OpeningRow[] | null;
  openings_progress: OpeningsProgress;
}
