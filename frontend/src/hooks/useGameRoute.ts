import { useEffect, useRef, useState } from 'react';
import type { LobbyHomeTab } from '../components/header/LobbyNavTabs';
import { apiFetch } from '../lib/api';
import { preloadStudio } from '../lib/studioPreload';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../types/diplomacy';
import {
  currentGameRoute,
  type GameRoute,
  parseGameRoute,
  urlFor,
} from '../utils/gameRoute';
import { myPowerIn } from '../utils/heroGame';
import type { ViewMode } from '../utils/viewMode';
import { readWatchRefusal } from './useSpectate';

export interface GameRouteOptions {
  viewMode: ViewMode;
  lobbyTab?: LobbyHomeTab;
  onLobbyTabRoute?: (tab: LobbyHomeTab) => void;
  activeGameId: string;
  profileUsername?: string | null;
  studioMapId?: string | null;
  authUser: AuthUser | null;
  /** The first read of who is signed in is done, so a link knows the player's seat. */
  authReady: boolean;
  matchPasscodes: Record<string, string>;
  /** Takes the player into a seat they hold: the lobby's resume path. */
  enterSeat: (gameId: string, power: Power) => Promise<void>;
  /** Opens a match to watch without a seat; rejects (after a toast) when it cannot be. */
  watchGame: (gameId: string) => Promise<void>;
  /** Leaves the board for the lobby, keeping any seat. False when the player stayed. */
  leaveToLobby: () => Promise<boolean>;
  /** Opens a user profile page (`null` for self). */
  openProfile?: (username: string | null) => Promise<boolean> | void;
  /** Opens the Account Settings page. */
  openSettings?: () => Promise<boolean> | void;
  openDisplay?: () => Promise<boolean> | void;
  openNotifications?: () => Promise<boolean> | void;
  /** Opens the public Statistics page. */
  openStats?: () => Promise<boolean> | void;
  /** Opens the privacy policy. */
  openPrivacy?: () => Promise<boolean> | void;
  /** Opens the new game page. */
  openNewGame?: () => Promise<boolean> | void;
  /** Opens the Terms of Service. */
  openTerms?: () => Promise<boolean> | void;
  /** Opens the Map Creator Studio. */
  openStudio?: (mapId?: string | null) => Promise<boolean> | void;
  /** Whether runtime feature flags have finished loading from `/api/features`. */
  featuresReady?: boolean;
  /** Whether the Map & Nation Creator Studio feature flag is enabled. */
  mapStudioEnabled?: boolean;
  triggerToast: (msg: string) => void;
}

/** A private match whose link was opened with no passcode: Join with code asks for it. */
export interface PasscodeRequest {
  gameId: string;
}

type UrlWrite = 'push' | 'replace';

function writeUrl(path: string, how: UrlWrite) {
  const { pathname, search, hash } = window.location;
  if (pathname + search + hash === path) return;
  if (how === 'push') window.history.pushState(null, '', path);
  else window.history.replaceState(null, '', path);
}

/**
 * The address bar and the screen on show, kept together. A match is at `/game/<id>`,
 * profiles at `/profile` and `/users/<username>`, and the lobby at `/`, so links open
 * directly, reloads keep the route, and Back/Forward follow history.
 */
export function useGameRoute(options: GameRouteOptions) {
  const {
    viewMode,
    lobbyTab,
    activeGameId,
    profileUsername = null,
    studioMapId = null,
    authReady,
    featuresReady = true,
  } = options;
  const latest = useRef(options);
  latest.current = options;

  const [initialRoute] = useState<GameRoute>(currentGameRoute);
  // While a link or a Back/Forward is being followed the screen is in between, so the
  // address is left alone; `finish` writes it once the screen has settled.
  const followingRef = useRef(
    initialRoute.kind === 'game' || initialRoute.kind === 'studio',
  );
  const nextWriteRef = useRef<UrlWrite>('replace');
  const navSeqRef = useRef(0);
  const [settled, setSettled] = useState(0);
  const [passcodeRequest, setPasscodeRequest] =
    useState<PasscodeRequest | null>(null);

  const finish = (seq: number, how: UrlWrite) => {
    if (seq !== navSeqRef.current) return;
    followingRef.current = false;
    nextWriteRef.current = how;
    setSettled((n) => n + 1);
  };

  /** Opens a match from its link. False when it could not be opened. */
  const openLink = async (gameId: string): Promise<boolean> => {
    const o = latest.current;
    let summary: MultiplayerGameSummary;
    try {
      const res = await apiFetch(`/games/${encodeURIComponent(gameId)}`);
      if (!res.ok) {
        o.triggerToast(await readWatchRefusal(res));
        return false;
      }
      summary = await res.json();
    } catch {
      o.triggerToast('Could not reach the server to open this campaign.');
      return false;
    }
    if (summary.is_sandbox) {
      o.triggerToast('Only multiplayer campaigns can be opened from a link.');
      return false;
    }
    try {
      const seat = myPowerIn(summary, latest.current.authUser);
      if (seat) {
        await latest.current.enterSeat(gameId, seat);
      } else if (
        summary.has_passcode &&
        !latest.current.matchPasscodes[gameId]
      ) {
        setPasscodeRequest({ gameId });
      } else {
        await latest.current.watchGame(gameId);
      }
      return true;
    } catch {
      return false;
    }
  };

  // A link opened on load waits for the first read of who is signed in.
  const startedRef = useRef(false);
  useEffect(() => {
    if (!authReady || startedRef.current) return;
    startedRef.current = true;
    if (initialRoute.kind !== 'game') return;
    const seq = ++navSeqRef.current;
    void openLink(initialRoute.gameId).then(() => finish(seq, 'replace'));
  }, [authReady]);

  // A `/studio` deep-link waits for runtime feature flags before entering Studio or redirecting to `/`.
  const studioStartedRef = useRef(false);
  useEffect(() => {
    if (!featuresReady || studioStartedRef.current) return;
    studioStartedRef.current = true;
    if (initialRoute.kind !== 'studio') return;
    const seq = ++navSeqRef.current;
    const o = latest.current;
    if (o.mapStudioEnabled && o.openStudio) {
      preloadStudio();
      void Promise.resolve(o.openStudio(initialRoute.mapId)).then((opened) =>
        finish(seq, opened === false ? 'push' : 'replace'),
      );
    } else {
      o.triggerToast('Map Creator Studio is not enabled on this server.');
      finish(seq, 'replace');
    }
  }, [featuresReady]);

  // Back and Forward: the address has already changed, so the screen follows it.
  useEffect(() => {
    const onPopState = async () => {
      const seq = ++navSeqRef.current;
      followingRef.current = true;
      const route = parseGameRoute(window.location);
      const o = latest.current;
      if (route.kind === 'lobby') {
        const left = o.viewMode === 'lobby' || (await o.leaveToLobby());
        if (left) o.onLobbyTabRoute?.(route.tab ?? 'games');
        // Staying on the board puts its address back.
        finish(seq, left ? 'replace' : 'push');
        return;
      }
      if (route.kind === 'profile') {
        const opened = o.openProfile
          ? await o.openProfile(route.username)
          : true;
        finish(seq, opened === false ? 'push' : 'replace');
        return;
      }
      if (route.kind === 'settings') {
        const opened = o.openSettings ? await o.openSettings() : true;
        finish(seq, opened === false ? 'push' : 'replace');
        return;
      }
      if (route.kind === 'display') {
        const opened = o.openDisplay ? await o.openDisplay() : true;
        finish(seq, opened === false ? 'push' : 'replace');
        return;
      }
      if (route.kind === 'notifications') {
        const opened = o.openNotifications ? await o.openNotifications() : true;
        finish(seq, opened === false ? 'push' : 'replace');
        return;
      }
      if (route.kind === 'stats') {
        const opened = o.openStats ? await o.openStats() : true;
        finish(seq, opened === false ? 'push' : 'replace');
        return;
      }
      if (route.kind === 'privacy') {
        const opened = o.openPrivacy ? await o.openPrivacy() : true;
        finish(seq, opened === false ? 'push' : 'replace');
        return;
      }
      if (route.kind === 'newGame') {
        const opened = o.openNewGame ? await o.openNewGame() : true;
        finish(seq, opened === false ? 'push' : 'replace');
        return;
      }
      if (route.kind === 'terms') {
        const opened = o.openTerms ? await o.openTerms() : true;
        finish(seq, opened === false ? 'push' : 'replace');
        return;
      }
      if (route.kind === 'studio') {
        if (!o.mapStudioEnabled) {
          const left = o.viewMode === 'lobby' || (await o.leaveToLobby());
          o.triggerToast('Map Creator Studio is not enabled on this server.');
          finish(seq, left ? 'replace' : 'push');
          return;
        }
        const opened = o.openStudio ? await o.openStudio(route.mapId) : true;
        finish(seq, opened === false ? 'push' : 'replace');
        return;
      }
      if (o.viewMode === 'multiplayer' && o.activeGameId === route.gameId) {
        finish(seq, 'replace');
        return;
      }
      // Another board is left through the lobby, which closes its private sandbox.
      if (
        o.viewMode !== 'lobby' &&
        o.viewMode !== 'profile' &&
        o.viewMode !== 'settings' &&
        o.viewMode !== 'display' &&
        o.viewMode !== 'notifications' &&
        o.viewMode !== 'stats' &&
        o.viewMode !== 'privacy' &&
        o.viewMode !== 'newGame' &&
        o.viewMode !== 'terms' &&
        !(await o.leaveToLobby())
      ) {
        finish(seq, 'push');
        return;
      }
      await openLink(route.gameId);
      finish(seq, 'replace');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Every other change of screen is a new page in the history.
  useEffect(() => {
    if (followingRef.current) return;
    const target = urlFor(
      viewMode,
      activeGameId,
      profileUsername,
      studioMapId,
      lobbyTab,
    );
    writeUrl(target, nextWriteRef.current);
    nextWriteRef.current = 'push';
  }, [viewMode, lobbyTab, activeGameId, profileUsername, studioMapId, settled]);

  return {
    /** A private match's link waiting on its passcode, for the lobby to ask. */
    passcodeRequest,
    clearPasscodeRequest: () => setPasscodeRequest(null),
    /** True while a direct `/studio` URL is waiting for runtime feature flags. */
    resolvingStudioRoute: initialRoute.kind === 'studio' && !featuresReady,
  };
}
