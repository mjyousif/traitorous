import { useEffect, useSyncExternalStore } from 'react';
import {
  type NotificationState,
  notificationStore,
} from '../lib/notificationStore';
import type { AuthUser } from '../types/diplomacy';
import type { ViewMode } from '../utils/viewMode';

/** How often the count is fetched while the tab is on screen and nothing else has asked. */
export const NOTIFICATION_POLL_MS = 2 * 60 * 1000;

/** The bell's state: who it is for and how many notices are unread. */
export function useNotificationState(): NotificationState {
  return useSyncExternalStore(
    notificationStore.subscribe,
    notificationStore.getState,
  );
}

interface NotificationSyncOptions {
  authUser: AuthUser | null;
  viewMode: ViewMode;
  activeGameId: string;
}

function onScreen(): boolean {
  return typeof document === 'undefined' || !document.hidden;
}

/**
 * Keeps the bell's count current (#683): on sign-in, when the tab comes back into view, on a
 * slow poll while it is on screen, and whenever the socket says notices changed (that part is
 * in `useDiplomacyWebSocket`).
 *
 * A match on screen never adds to the count: while the player has a match open, any unread
 * notice about it is marked read.
 */
export function useNotificationSync({
  authUser,
  viewMode,
  activeGameId,
}: NotificationSyncOptions): void {
  const account = authUser?.id ?? null;
  const { unreadGameIds } = useNotificationState();

  useEffect(() => {
    notificationStore.setAccount(account);
    if (!account) return;
    void notificationStore.refresh();
    const onVisible = () => {
      if (onScreen()) notificationStore.requestRefresh();
    };
    const poll = window.setInterval(onVisible, NOTIFICATION_POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [account]);

  const viewingMatch =
    viewMode === 'multiplayer' && activeGameId ? activeGameId : null;
  const viewingHasUnread =
    !!viewingMatch && unreadGameIds.includes(viewingMatch);

  useEffect(() => {
    if (!account || !viewingMatch || !viewingHasUnread) return;
    if (onScreen()) {
      void notificationStore.markRead({ game_id: viewingMatch });
      return;
    }
    // A background tab is not looking at the match: wait until it is.
    const onVisible = () => {
      if (onScreen())
        void notificationStore.markRead({ game_id: viewingMatch });
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [account, viewingMatch, viewingHasUnread]);
}
