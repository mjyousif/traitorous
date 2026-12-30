import type { Order, Power } from './diplomacy';

export type PressEventKind =
  | 'seat_joined'
  | 'seat_claimed_from_cd'
  | 'seat_released'
  | 'player_surrendered'
  | 'match_started'
  | 'player_kicked'
  | 'player_banned'
  | 'player_unbanned'
  | 'admin_action'
  | 'game_over'
  | 'clock_paused'
  | 'clock_resumed'
  | 'clock_extended';

/**
 * A press (chat) message as this player may see it. `recipients` is empty for the public box;
 * with recipients it is a private thread message. Either may be `anonymous`. `sender` is null
 * while an anonymous author is hidden (it is the player's own power on their own anonymous
 * messages, and everyone's once the game is over); a hidden author's private message lists the
 * whole thread as `recipients`, so the one power missing from the list cannot name them. `orders`
 * holds the moves a private message suggests for units of its sender and recipients (empty for a
 * plain message).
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
  /** Response action for suggested orders (`decline`). */
  suggestion_action?: 'decline' | null;
  /** Non-chat lifecycle/moderation/clock/admin event kind (always public). */
  event_kind?: PressEventKind | null;
  /** Structured non-PII payload for a system event card. */
  event_data?: Record<string, unknown>;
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
