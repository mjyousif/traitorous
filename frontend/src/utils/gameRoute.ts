import type { LobbyHomeTab } from '../components/header/LobbyNavTabs';
import type { ViewMode } from './viewMode';

/**
 * What the address bar asks for: a game by its link (`/game/<id>`), a user profile
 * (`/profile` or `/users/<username>`), account settings (`/settings`), the notifications page (`/notifications`), the public Statistics
 * page (`/stats`), the privacy policy (`/privacy`), the Terms of Service (`/terms`), the new game
 * page (`/new`), Map Studio (`/studio`), or the lobby (anything else). A sandbox has no
 * address: it is opened from the lobby.
 */
export type GameRoute =
  | { kind: 'game'; gameId: string }
  | { kind: 'profile'; username: string | null }
  | { kind: 'settings' }
  | { kind: 'display' }
  | { kind: 'notifications' }
  | { kind: 'stats' }
  | { kind: 'privacy' }
  | { kind: 'newGame' }
  | { kind: 'terms' }
  | { kind: 'studio'; mapId: string | null }
  | { kind: 'lobby'; tab?: LobbyHomeTab };

const GAME_PATH = /^\/game\/([A-Za-z0-9_]+)\/?$/;
const SELF_PROFILE_PATH = /^\/profile\/?$/;
const USER_PROFILE_PATH = /^\/users\/([^/]+)\/?$/;
const SETTINGS_PATH = /^\/settings\/?$/;
const DISPLAY_PATH = /^\/display\/?$/;
const NOTIFICATIONS_PATH = /^\/notifications\/?$/;
const STATS_PATH = /^\/stats\/?$/;
const PRIVACY_PATH = /^\/privacy\/?$/;
const NEW_GAME_PATH = /^\/new\/?$/;
const TERMS_PATH = /^\/terms\/?$/;
const STUDIO_PATH = /^\/studio(?:\/([a-z0-9_-]{1,64}))?\/?$/;
const GAMES_PATH = /^\/games\/?$/;
const SANDBOXES_PATH = /^\/sandboxes\/?$/;
const JOIN_PATH = /^\/join\/?$/;

/**
 * Whether a game can be opened from a link. Only multiplayer matches (`mp_`) can: a solo
 * (`solo_`), saved (`saved_`) or private (`sbx_`) sandbox belongs to one player.
 */
export function isLinkableGameId(gameId: string): boolean {
  return gameId.startsWith('mp_');
}

/** Reads a location. A link to a game that cannot be linked is the lobby. */
export function parseGameRoute(loc: {
  pathname: string;
  search: string;
  hash: string;
}): GameRoute {
  const match = GAME_PATH.exec(loc.pathname);
  if (match && isLinkableGameId(match[1])) {
    return { kind: 'game', gameId: match[1] };
  }
  if (SELF_PROFILE_PATH.test(loc.pathname)) {
    return { kind: 'profile', username: null };
  }
  if (SETTINGS_PATH.test(loc.pathname)) {
    return { kind: 'settings' };
  }
  if (DISPLAY_PATH.test(loc.pathname)) {
    return { kind: 'display' };
  }
  if (NOTIFICATIONS_PATH.test(loc.pathname)) {
    return { kind: 'notifications' };
  }
  if (STATS_PATH.test(loc.pathname)) {
    return { kind: 'stats' };
  }
  if (PRIVACY_PATH.test(loc.pathname)) {
    return { kind: 'privacy' };
  }
  if (NEW_GAME_PATH.test(loc.pathname)) {
    return { kind: 'newGame' };
  }
  if (TERMS_PATH.test(loc.pathname)) {
    return { kind: 'terms' };
  }
  const studioMatch = STUDIO_PATH.exec(loc.pathname);
  if (studioMatch) {
    return { kind: 'studio', mapId: studioMatch[1] ?? null };
  }
  if (GAMES_PATH.test(loc.pathname)) {
    return { kind: 'lobby', tab: 'games' };
  }
  if (SANDBOXES_PATH.test(loc.pathname)) {
    return { kind: 'lobby', tab: 'sandboxes' };
  }
  if (JOIN_PATH.test(loc.pathname)) {
    return { kind: 'lobby', tab: 'join' };
  }
  const userMatch = USER_PROFILE_PATH.exec(loc.pathname);
  if (userMatch) {
    try {
      const decoded = decodeURIComponent(userMatch[1]).trim();
      if (decoded) {
        return { kind: 'profile', username: decoded };
      }
    } catch {
      return { kind: 'lobby' };
    }
  }
  return { kind: 'lobby' };
}

/** The route of the page as loaded now. */
export function currentGameRoute(): GameRoute {
  if (typeof window === 'undefined') return { kind: 'lobby' };
  return parseGameRoute(window.location);
}

/**
 * The screen the app opens on: `'profile'` for `/profile` or `/users/:username`, `'settings'`
 * for `/settings`, `'notifications'` for `/notifications`, `'stats'` for `/stats`, `'privacy'` for `/privacy`, `'terms'` for `/terms`, `'newGame'` for `/new`, else `'lobby'`. A game link
 * also starts in the lobby, and `useGameRoute` opens the game from there.
 */
export function initialViewMode(): ViewMode {
  const kind = currentGameRoute().kind;
  if (kind === 'profile') return 'profile';
  if (kind === 'settings') return 'settings';
  if (kind === 'display') return 'display';
  if (kind === 'notifications') return 'notifications';
  if (kind === 'stats') return 'stats';
  if (kind === 'privacy') return 'privacy';
  if (kind === 'newGame') return 'newGame';
  if (kind === 'terms') return 'terms';
  return 'lobby';
}

/** Initial homepage tab when loaded on `/games`, `/sandboxes`, or `/join`. */
export function initialLobbyTab(): LobbyHomeTab {
  const route = currentGameRoute();
  return route.kind === 'lobby' && route.tab ? route.tab : 'games';
}

/** Initial profile target (`null` for self `/profile`) when loaded directly on a profile route. */
export function initialProfileUsername(): string | null {
  const route = currentGameRoute();
  return route.kind === 'profile' ? route.username : null;
}

/** Initial studio map ID (`null` for new/default studio) when loaded directly on `/studio/:mapId`. */
export function initialStudioMapId(): string | null {
  const route = currentGameRoute();
  return route.kind === 'studio' ? route.mapId : null;
}

/** The path a studio route points to (`null` means `/studio`). */
export function studioPath(mapId: string | null = null): string {
  return mapId ? `/studio/${encodeURIComponent(mapId)}` : '/studio';
}

/** The new game page. */
export const NEW_GAME_PAGE_PATH = '/new';

/** The path a game's link points to. */
export function gamePath(gameId: string): string {
  return `/game/${gameId}`;
}

/** The path a profile link points to (`null` means `/profile`). */
export function profilePath(username: string | null): string {
  return username === null
    ? '/profile'
    : `/users/${encodeURIComponent(username)}`;
}

/** The full link to a game, to share. It never holds a passcode. */
export function gameLink(gameId: string): string {
  return `${window.location.origin}${gamePath(gameId)}`;
}

/**
 * The address the screen on show should have, or null to leave it as it is. A match is
 * its link; a profile is `/profile` or `/users/<username>`; the lobby and a sandbox are `/`.
 */
export function urlFor(
  viewMode: ViewMode,
  activeGameId: string,
  profileUsername: string | null = null,
  studioMapId: string | null = null,
  lobbyTab?: LobbyHomeTab,
): string {
  if (viewMode === 'multiplayer' && isLinkableGameId(activeGameId)) {
    return gamePath(activeGameId);
  }
  if (viewMode === 'profile') {
    return profilePath(profileUsername);
  }
  if (viewMode === 'settings') {
    return '/settings';
  }
  if (viewMode === 'display') {
    return '/display';
  }
  if (viewMode === 'notifications') {
    return '/notifications';
  }
  if (viewMode === 'stats') {
    return '/stats';
  }
  if (viewMode === 'privacy') {
    return '/privacy';
  }
  if (viewMode === 'newGame') {
    return NEW_GAME_PAGE_PATH;
  }
  if (viewMode === 'terms') {
    return '/terms';
  }
  if (viewMode === 'studio') {
    return studioPath(studioMapId);
  }
  if (viewMode === 'lobby' && lobbyTab) {
    if (lobbyTab === 'sandboxes') return '/sandboxes';
    if (lobbyTab === 'join') return '/join';
    return '/games';
  }
  return '/';
}
