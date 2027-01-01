/**
 * In-app notices (#683). Mirrors `backend/domain/notifications.py`.
 *
 * A notice says only what a turn email may say: the match's name, the turn, the reader's own
 * power, the deadline, and the winner or the powers sharing a draw.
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
  /** Display names of the powers sharing a draw; null/absent otherwise. */
  draw_powers?: string[] | null;
  /** Set when the match ended because its end year ran out. */
  end_year?: number | null;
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
  { ids: string[] } | { game_id: string } | { all: true };

/** Mirrors `NotificationSettingsResponse` in `backend/domain/requests.py` (#494, #831). */
export interface NotificationSettings {
  email_on_adjudication: boolean;
  /** Stored for #832 (Web Push); hidden in Account Settings until push ships. */
  push_on_adjudication: boolean;
  /** Optional IANA timezone for turn-email deadlines; null falls back to UTC. */
  timezone: string | null;
  /** Whether this server sends turn emails at all (needs Amazon SES configuration). */
  delivery_enabled: boolean;
}

/** Mirrors `UpdateNotificationSettingsRequest` in `backend/domain/requests.py`. */
export interface UpdateNotificationSettings {
  email_on_adjudication?: boolean;
  push_on_adjudication?: boolean;
  timezone?: string | null;
}
