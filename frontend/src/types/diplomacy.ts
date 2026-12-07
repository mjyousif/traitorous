import type { DrawProposal } from './draws';
import type { MatchStatus } from './lobby';
import type {
  CreateGameRequest,
  GameRules,
  PressRule,
  StartUnlock,
} from './newGame';

export type { LobbyBrowsePage, LobbyGameRow, MatchStatus } from './lobby';
export type { Assignment } from './newGame';
export type {
  CreateGameRequest,
  DrawProposal,
  GameRules,
  PressRule,
  StartUnlock,
};
/** Open power identifier hydrated dynamically from the active Map Pack (e.g. `'FRANCE'`, `'ATHENS'`). */
export type PowerId = string;

/** Backward-compatible alias for `PowerId`. */
export type Power = PowerId;

export type UnitType = 'A' | 'F';

export type ProvinceType = 'LAND' | 'COAST' | 'SEA' | 'IMPASSABLE';

export type OrderType =
  | 'HOLD'
  | 'MOVE'
  | 'SUPPORT'
  | 'CONVOY'
  | 'BUILD'
  | 'DISBAND'
  | 'WAIVE'
  | 'RETREAT';

export type IssueSeverity = 'error' | 'warning' | 'info';

export type IssueCode =
  | 'ILLEGAL_MOVE'
  | 'ILLEGAL_SUPPORT'
  | 'ILLEGAL_CONVOY'
  | 'SELF_BOUNCE'
  | 'SELF_OCCUPIED_BOUNCE'
  | 'FRIENDLY_FIRE'
  | 'UNMATCHED_SUPPORT'
  | 'BROKEN_CONVOY'
  | 'UNASSIGNED_UNIT'
  | 'VOID_SUPPORT_SELF';

export interface ProvinceInfo {
  id: string;
  name: string;
  type: ProvinceType;
  is_supply_center: boolean;
  home_power: Power | null;
  coasts: string[];
  army_adj: string[];
  fleet_adj: Record<string, string[]>;
}

export interface Unit {
  id: string;
  power: Power;
  unit_type: UnitType;
  province: string;
  coast?: string | null;
  is_dislodged?: boolean;
}

export interface Order {
  unit_id: string;
  power: Power;
  unit_type: UnitType;
  origin: string;
  origin_coast?: string | null;
  order_type: OrderType;
  target?: string | null;
  target_coast?: string | null;
  aux_unit_origin?: string | null;
  via_convoy: boolean;
  is_explicit: boolean;
}

export interface ValidationIssue {
  id: string;
  severity: IssueSeverity;
  code: IssueCode;
  title: string;
  message: string;
  unit_ids: string[];
  provinces: string[];
  power: Power;
}

export interface OrderResolution {
  unit_id: string;
  origin: string;
  order_type: OrderType;
  target?: string | null;
  succeeded: boolean;
  bounced: boolean;
  cut: boolean;
  dislodged: boolean;
  dislodged_by?: string | null;
  attack_strength: number;
  defense_strength: number;
  reason: string;
}

export interface SimulationResult {
  resolutions: Record<string, OrderResolution>;
  summary: string[];
  new_units: Unit[];
  new_ownership: Record<string, Power>;
  next_season?: string | null;
  next_year?: number | null;
  next_phase?: string | null;
  builds?: Record<Power, { count: number; homes: string[] }> | null;
  retreats?: Record<Power, Record<string, string[]>> | null;
  winner?: Power | null;
}

export type TimerStage = 'voting' | 'running' | 'paused';

/** A vote on a phase's length: a number of minutes the vote offers ('15'), or 'pause'. */
export type TimerChoice = `${number}` | 'pause';

/** A match's clock lengths, set by the host. They apply from the next vote or phase. */
export interface TimerSettings {
  vote_minutes: number[]; // 1 to 3 distinct lengths, shortest first
  fixed_phase_minutes: number; // Retreats and Adjustments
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
  ready_powers: Power[];
  remaining_seconds: number | null;
  extensions_needed: number;
}

export interface ConvoyReach {
  direct: string[];
  chained: string[];
}

export interface SupportOption {
  unit_id: string;
  province: string;
  hold: boolean;
  moves: string[];
}

export interface UnitMoveOptions {
  direct_moves: string[];
  active_convoys: string[];
  potential_convoys: string[];
  /** The `potential_convoys` the unit's own power can reach with its own fleets alone. */
  own_fleet_convoys?: string[];
  convoyable_armies?: ConvoyReach | null;
  convoy_targets: Record<string, ConvoyReach>;
  valid_supports: SupportOption[];
}

export interface AdminActionLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  season: string;
  year: number;
  phase: string;
  summary_lines: string[];
  acknowledged_by: string[];
}

export interface GameState {
  game_id: string;
  map_id?: string;
  season: string;
  year: number;
  phase: string;
  scenario_id: string;
  active_power: Power;
  units: Unit[];
  orders: Record<string, Order>;
  ownership: Record<string, Power>;
  finalized_powers: Power[];
  surrendered_powers?: Power[];
  issues: ValidationIssue[];
  /** The phase being played, resolved from the viewer's orders with everyone else holding. A guess, never a result. */
  preview?: SimulationResult | null;
  /** Only on an "Admin" history snapshot: the board edit it records. */
  admin_resolution?: SimulationResult | null;
  turn_history: string[];
  builds?: Record<Power, { count: number; homes: string[] }> | null;
  retreats?: Record<Power, Record<string, string[]>> | null;
  winner?: Power | null;
  /** Set once a draw is agreed: the powers sharing it. The game is then over, like a win. */
  draw_powers?: Power[];
  /** The draw on the table, public to everyone in the match. */
  draw_proposal?: DrawProposal | null;
  timer?: PhaseTimer | null;
  timer_settings?: TimerSettings;
  /** The options the host picked when creating the match. Absent from an older save. */
  rules?: GameRules;
  admin_log?: AdminActionLogEntry[];
  state_revision?: number;
  board_revision?: number;
  unit_options?: Record<string, UnitMoveOptions>;
}

/** One resolved phase in a game's history, as the turn selector lists it (oldest first). */
export interface TurnHistoryEntry {
  index: number;
  season: string;
  year: number;
  phase: string;
  /** Client-side tag: true for phases resolved in Hypothetical Mode. */
  hypothetical?: boolean;
}

/**
 * A resolved phase as it began, with every power's orders and how each resolved. Orders are
 * public once their phase has resolved, so this holds all seven powers' orders.
 */
export interface TurnRecord extends TurnHistoryEntry {
  units: Unit[];
  orders: Record<string, Order>;
  ownership: Record<string, Power>;
  builds?: Record<Power, { count: number; homes: string[] }> | null;
  retreats?: Record<Power, Record<string, string[]>> | null;
  resolution: SimulationResult;
}

export interface FinalizeResponse {
  finalized: boolean;
  requires_confirmation: boolean;
  issues: ValidationIssue[];
  state: GameState;
}

export interface PowerMeta {
  id: Power;
  name: string;
  shortName: string;
  adjective: string;
  color: string;
  fillColor: string;
  borderColor: string;
  lightBg: string;
  uiColor?: string;
}

export interface GameParticipant {
  user_id: string;
  display_name: string;
  power: Power;
  joined_at: string;
  surrendered?: boolean;
  surrendered_at?: string | null;
  game_over_seen_at?: string | null;
  hidden_at?: string | null;
}

export interface MultiplayerGameSummary {
  game_id: string;
  name: string;
  map_id?: string;
  /**
   * `pregame` is the waiting room: players claim seats, but the board stays closed until the host
   * starts the game. `waiting` is a started game with fewer than two players.
   */
  status: MatchStatus;
  winner?: Power | null;
  draw_powers?: Power[];
  completed_at?: string | null;
  season: string;
  year: number;
  phase: string;
  created_by: string;
  creator_id?: string | null;
  created_at: string;
  /** When a phase last resolved; null until the first one does. */
  last_moved_at?: string | null;
  participants: Record<string, GameParticipant>;
  finalized_powers: Power[];
  surrendered_powers?: Power[];
  is_sandbox: boolean;
  is_draft?: boolean;
  is_private?: boolean;
  has_passcode?: boolean;
  /** The board for a small map. Only `GET /api/games/mine` sends it; null everywhere else. */
  board?: BoardPreview | null;
  /** Unix time the running phase clock ends; null when untimed, voting or paused. */
  deadline?: number | null;
  /** A copy of the match's `GameState.rules`, so a list can show them without the board. */
  rules?: GameRules;
  /** Server-only (whom the host removed from the waiting room): always empty here. */
  lobby_removals?: Record<string, number>;
  /** The host's seat, since the host's account id is not sent to other players. */
  host_power?: Power | null;
}

export interface PreviewUnit {
  power: Power;
  unit_type: UnitType;
  province: string;
  coast?: string | null;
}

/**
 * Who owns what and where the units stand, with no orders: what a mini map is drawn from.
 * `ownership` is as a map colours it: it also names the home power of land nobody has claimed.
 */
export interface BoardPreview {
  ownership: Record<string, Power>;
  units: PreviewUnit[];
}

export interface JoinGameRequest {
  power: Power;
  user_id?: string;
  display_name?: string | null;
  passcode?: string | null;
}

export interface AuthUser {
  id: string;
  user_id?: string;
  email: string | null;
  displayName: string;
  fullName?: string;
  isLocalDemo?: boolean;
  needsUsernameSetup?: boolean;
}
export interface AdminStatusResponse {
  is_creator: boolean;
  can_rollback: boolean;
  history_count: number;
  history_entries?: TurnHistoryEntry[];
  creator_id?: string | null;
}

export interface AdminBatchBoardEditRequest {
  expected_revision: number;
  expected_season: string;
  expected_year: number;
  expected_phase: string;
  units: Unit[];
  ownership: Record<string, Power>;
  orders?: Record<string, Order> | null;
  summary_lines?: string[] | null;
}

export interface WebSocketGameUpdate {
  type: 'game_update';
  game_id: string;
  state: GameState;
  summary: MultiplayerGameSummary | null;
}

/** Public matches only: the lobby socket never lists a private campaign or a sandbox. */
export interface WebSocketLobbyUpdate {
  type: 'lobby_update';
  games: MultiplayerGameSummary[];
}

/**
 * A press (chat) message as this player may see it. `recipients` is empty for the public box;
 * with recipients it is a private thread message. Either may be `anonymous`. `sender` is null
 * while an anonymous author is hidden (it is the player's own power on their own anonymous
 * messages, and everyone's once the game is over); a hidden author's private message lists the
 * whole thread as `recipients`, so the one power missing from the list cannot name them. `orders` holds the moves a
 * private message suggests for units of its sender and recipients (empty for a plain message).
 */
export interface PressMessage {
  id: string;
  /** Counts up within a game. */
  seq: number;
  sender: Power | null;
  anonymous: boolean;
  recipients: Power[];
  body: string;
  sent_at: string;
  season: string;
  year: number;
  phase: string;
  orders: Order[];
  reply_to_id?: string | null;
  draw_powers?: Power[];
  draw_action?: 'propose' | 'accept' | 'decline' | null;
  /** Sent in the waiting room, before the game started: public and signed. */
  waiting_room?: boolean;
  /** When its author took the seat they wrote from (`GameParticipant.joined_at`). */
  seat_since?: string | null;
}

/** `GET /api/press`: what the player's power may read, oldest first. */
export interface PressFeed {
  /** The seat the feed is for; null for a spectator, who is sent the public box alone. */
  power: Power | null;
  messages: PressMessage[];
  /** Server-persisted per-channel read cursors for the seat (`{}` for spectators). */
  last_read?: Record<string, number>;
}

export interface PressReadRequest {
  power: Power;
  channel: string;
  seq: number;
}

export interface PressReadResponse {
  power: Power;
  last_read: Record<string, number>;
}

export interface PressPostRequest {
  power: Power;
  recipients: Power[];
  anonymous: boolean;
  /** May be empty when `orders` are attached. */
  body: string;
  /** Suggested orders: public press, a signed private thread, or a 1-to-1 anonymous backchannel. */
  orders?: Order[];
  /** Optional ID of an earlier press message this suggestion was edited from. */
  reply_to_id?: string | null;
}

/** New press for the seat this socket connected as. */
export interface WebSocketPressUpdate {
  type: 'press';
  game_id: string;
  power: Power;
  messages: PressMessage[];
}

/** Updated read cursors for another device/tab connected to the same seat. */
export interface WebSocketPressReadUpdate {
  type: 'press_read';
  game_id: string;
  power: Power;
  last_read: Record<string, number>;
}

export type WebSocketMessage =
  | WebSocketGameUpdate
  | WebSocketLobbyUpdate
  | WebSocketPressUpdate
  | WebSocketPressReadUpdate
  | { type: 'pong' };

export interface ScenarioRequest {
  scenario_id: string;
  active_power?: Power | null;
}

export interface SeedScenarioRequest {
  scenario_id: string;
  game_id?: string | null;
  active_power?: Power | null;
}

export type {
  CareerStats,
  GlobalSearchResponse,
  HistoricalGameEntry,
  HistoricalGameResult,
  HistoricalGamesPage,
  SearchGameHit,
  SearchMapHit,
  SearchType,
  SearchUserHit,
  SharedGameEntry,
  UserProfileResponse,
} from './searchProfile';
export type {
  CampaignAward,
  CampaignStatsResponse,
  OpeningPlayed,
  PowerStats,
  ProvinceHeat,
  SCTimelinePoint,
} from './stats';
