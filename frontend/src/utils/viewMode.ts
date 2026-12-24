export type ViewMode =
  | 'lobby'
  | 'sandbox'
  | 'multiplayer'
  | 'profile'
  | 'settings'
  | 'display'
  | 'notifications'
  | 'stats'
  | 'privacy'
  | 'terms'
  | 'studio'
  | 'newGame';

export const PRIVACY_PATH = '/privacy';
export const TERMS_PATH = '/terms';

/** True when the player is looking at a game board (Solo Sandbox or Multiplayer). */
export function isBoardView(
  viewMode: ViewMode,
): viewMode is 'sandbox' | 'multiplayer' {
  return viewMode === 'sandbox' || viewMode === 'multiplayer';
}
