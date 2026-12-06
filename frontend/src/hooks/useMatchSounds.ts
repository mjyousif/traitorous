import { useEffect, useMemo, useRef } from 'react';
import { pressStore } from '../lib/pressStore';
import type { AuthUser, GameState, Power } from '../types/diplomacy';
import { getUnacknowledgedAdminEntries } from '../utils/adminHelpers';
import {
  playSoundNotification,
  pressSoundsFor,
  type SoundPrefs,
} from '../utils/soundNotifications';
import type { ViewMode } from '../utils/viewMode';

/**
 * Plays the press chimes (`dm`, `public`, `anon`) for messages that arrive in the match on
 * screen. The store only reports press for the open match and seat, after its first read, so
 * the initial load never chimes; the player's own messages are dropped by `pressSoundsFor`.
 */
export function usePressSounds(prefs: SoundPrefs): void {
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  useEffect(
    () =>
      pressStore.subscribeIncoming((messages, power) => {
        for (const kind of pressSoundsFor(messages, power)) {
          playSoundNotification(kind, prefsRef.current);
        }
      }),
    [],
  );
}

export interface UseAdminSoundsOptions {
  viewMode: ViewMode;
  gameState: GameState | null;
  authUser: AuthUser | null;
  lockedPower: Power | null;
  sandboxGameId: string | null;
  prefs: SoundPrefs;
}

interface AdminSnapshot {
  gameId: string;
  ids: Set<string>;
}

/**
 * Plays the `admin` chime when an `admin_log` entry the viewer has not acknowledged appears in
 * a live match. The host's own entries arrive acknowledged by them, so they never chime the
 * host. Opening a match, switching games or a private sandbox never chimes.
 */
export function useAdminSounds({
  viewMode,
  gameState,
  authUser,
  lockedPower,
  sandboxGameId,
  prefs,
}: UseAdminSoundsOptions): void {
  const unacknowledged = useMemo(
    () =>
      getUnacknowledgedAdminEntries(
        gameState?.admin_log,
        authUser,
        lockedPower,
        viewMode,
      ),
    [gameState?.admin_log, authUser, lockedPower, viewMode],
  );
  const gameId = gameState?.game_id ?? null;
  const prevRef = useRef<AdminSnapshot | null>(null);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  useEffect(() => {
    if (viewMode !== 'multiplayer' || sandboxGameId || !gameId) {
      prevRef.current = null;
      return;
    }
    const ids = new Set(unacknowledged.map((entry) => entry.id));
    const prev = prevRef.current;
    prevRef.current = { gameId, ids };
    if (!prev || prev.gameId !== gameId) return;
    for (const id of ids) {
      if (!prev.ids.has(id)) {
        playSoundNotification('admin', prefsRef.current);
        return;
      }
    }
  }, [viewMode, sandboxGameId, gameId, unacknowledged]);
}
