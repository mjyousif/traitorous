/**
 * In-app notices (#683). Mirrors `backend/domain/notifications.py`.
 *
 * A notice says only what a turn email may say: the match's name, the turn, the reader's own
 * power, the deadline and the winner.
 */

export type NotificationKind = 'orders_due' | 'game_over';

export interface AppNotification {
  id: string;
  game_id: string;
  kind: NotificationKind;
  /** The phase now open (orders_due) or the turn that ended the match (game_over). */
  turn: string;
  game_name: string;
  power_name: string;
  /** Unix time (seconds) the phase's clock ends; null without a running clock. */
  deadline: number | null;
  winner_name: string | null;
  created_at: string;
  read: boolean;
}

export interface NotificationCount {
  unread_count: number;
  /** The matches with unread notices, so the one on screen can be marked read. */
  unread_game_ids: string[];
}

export interface NotificationFeed extends NotificationCount {
  notifications: AppNotification[];
  has_more: boolean;
}

/** Exactly one target: some notices, one match's, or all of them. */
export type MarkReadTarget =
  | { ids: string[] }
  | { game_id: string }
  | { all: true };
