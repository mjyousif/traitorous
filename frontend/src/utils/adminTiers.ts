import type { MultiplayerGameSummary } from '../types/diplomacy';
import type { ViewMode } from './viewMode';

/**
 * Admin actions by how much power they give the host (#524), mirroring
 * `backend/security/admin_tiers.py`. The server refuses anything above the match's level; the
 * client only hides or disables what would be refused.
 */
export type AdminTier = 'clock' | 'turn' | 'board';
export type AdminLevel = 'full' | 'clock' | 'none';

const TIERS: Record<AdminLevel, readonly AdminTier[]> = {
  full: ['clock', 'turn', 'board'],
  clock: ['clock'],
  none: [],
};

/** Why a control is off in a public match. */
export const PUBLIC_MATCH_ADMIN_NOTE = 'Not available in public matches.';

/**
 * How much admin power the host of the board on screen has. A sandbox, or a board with no match
 * summary, is the player's own, so every tier is theirs. A private match's host keeps every tier;
 * a public match's host only runs the clock.
 */
export function adminLevel(
  summary: MultiplayerGameSummary | null,
  viewMode: ViewMode,
): AdminLevel {
  if (viewMode === 'sandbox' || !summary || summary.is_sandbox) return 'full';
  return summary.is_private ? 'full' : 'clock';
}

export function adminCan(level: AdminLevel, tier: AdminTier): boolean {
  return TIERS[level].includes(tier);
}
