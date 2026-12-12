import type {
  AdminActionLogEntry,
  Order,
  PowerId,
  PressMessage,
  Unit,
} from './diplomacy';
import type { GameRules } from './newGame';

/**
 * `GET /api/account/export` (#693): mirrors `backend/domain/account_export.py`. The browser adds
 * `passkeys` before saving the file, since only Supabase Auth's client lists them.
 */
export interface ExportedAccount {
  user_id: string;
  email: string | null;
  username: string | null;
  portrait_url: string | null;
  created_at: string | null;
  user_metadata: Record<string, unknown>;
}

export interface ExportedTurnOrders {
  season: string;
  year: number;
  phase: string;
  orders: Order[];
}

export type ExportedSeatResult =
  | 'won'
  | 'drew'
  | 'lost'
  | 'surrendered'
  | 'in_progress';

export interface ExportedSeat {
  power: PowerId;
  joined_at: string;
  surrendered: boolean;
  surrendered_at: string | null;
  hidden_at: string | null;
  result: ExportedSeatResult;
  press: PressMessage[];
  orders: ExportedTurnOrders[];
}

export interface ExportedGame {
  game_id: string;
  name: string;
  map_id: string;
  status: string;
  created_at: string;
  completed_at: string | null;
  season: string;
  year: number;
  phase: string;
  is_private: boolean;
  is_host: boolean;
  winner: PowerId | null;
  draw_powers: PowerId[];
  rules: GameRules;
  seats: ExportedSeat[];
  admin_actions: AdminActionLogEntry[];
}

export interface ExportedSandbox {
  game_id: string;
  name: string;
  map_id: string;
  created_at: string;
  season: string;
  year: number;
  phase: string;
  units: Unit[];
  ownership: Record<string, PowerId>;
  orders: Record<string, Order>;
}

/** A passkey's name and dates. Never its key material. */
export interface ExportedPasskey {
  name: string | null;
  created_at: string | null;
  last_used_at: string | null;
}

export interface AccountExport {
  format_version: number;
  exported_at: string;
  account: ExportedAccount & { passkeys?: ExportedPasskey[] };
  games: ExportedGame[];
  sandboxes: ExportedSandbox[];
}
