import type { Power } from './diplomacy';

export type SearchType = 'all' | 'games' | 'users' | 'maps';

export interface SearchGameHit {
  game_id: string;
  name: string;
  map_id: string;
  map_name: string;
  status: 'pregame' | 'waiting' | 'active' | 'completed' | string;
  season: string;
  year: number;
  phase: string;
  player_count: number;
  max_players: number;
  is_private: boolean;
  has_passcode: boolean;
  is_participant: boolean;
  my_power: Power | null;
  open_powers: Power[];
  action: 'open' | 'join' | 'spectate';
  winner: Power | null;
}

export interface SearchUserHit {
  username: string;
  display_name: string;
  avatar_url: string | null;
  shared_games_count: number;
  is_self: boolean;
}

export interface SearchMapHit {
  map_id: string;
  name: string;
  creator: string | null;
  supply_center_count: number;
}

export interface GlobalSearchResponse {
  query: string;
  games: SearchGameHit[];
  users: SearchUserHit[];
  maps: SearchMapHit[];
}

export type HistoricalGameResult =
  | 'Solo'
  | 'Draw'
  | 'Survived'
  | 'Eliminated'
  | 'Surrendered';

export interface CareerStats {
  games_played: number;
  solos: number;
  draws: number;
  win_rate: number;
  survived_games: number;
  survival_rate: number;
  units_created: number;
  units_destroyed: number;
  foreign_supports_given: number;
  foreign_supports_received: number;
  favorite_nation: Power | null;
  favorite_nation_games: number;
}

export interface SharedGameEntry {
  game_id: string;
  name: string;
  status: string;
  season: string;
  year: number;
  phase: string;
  is_private: boolean;
  viewer_power: Power;
  target_power: Power;
  winner: Power | null;
  outcome: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface HistoricalGameEntry {
  game_id: string;
  name: string;
  map_name: string;
  power: Power;
  final_sc_count: number;
  result: HistoricalGameResult;
  winner: Power | null;
  season: string;
  year: number;
  completed_at: string | null;
  created_at: string;
}

export interface HistoricalGamesPage {
  items: HistoricalGameEntry[];
  total: number;
  page: number;
  page_size: number;
}

export interface UserProfileResponse {
  username: string;
  display_name: string;
  avatar_url: string | null;
  joined_at: string | null;
  is_self: boolean;
}

export interface UserGamesResponse {
  shared_games: SharedGameEntry[];
  historical_games: HistoricalGamesPage;
}
