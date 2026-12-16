import type {
  MarkReadTarget,
  NotificationCount,
  NotificationFeed,
} from '../types/notifications';
import { apiFetch, readErrorDetail } from './api';

/**
 * The notification bell's unread count (#683). Like `pressStore` it lives outside React, so the
 * socket hook (which hears that notices changed), the top bar's bell and the notifications page
 * share it without props through App.
 *
 * It holds nothing while signed out: `setAccount(null)` empties it, and refreshes are skipped.
 * Refreshes are coalesced: a burst of socket messages becomes one request at most every
 * `REFRESH_SPACING_MS`, with one more once the burst ends.
 */
export interface NotificationState {
  /** The signed-in account the count belongs to, or null. */
  account: string | null;
  unreadCount: number;
  unreadGameIds: string[];
}

export const REFRESH_SPACING_MS = 3000;

const EMPTY: NotificationState = {
  account: null,
  unreadCount: 0,
  unreadGameIds: [],
};

let state: NotificationState = EMPTY;
const listeners = new Set<() => void>();
let inFlight: Promise<void> | null = null;
let lastRefreshAt = 0;
let trailing: ReturnType<typeof setTimeout> | null = null;

function set(next: NotificationState): void {
  state = next;
  for (const listener of listeners) listener();
}

function applyCount(account: string, count: NotificationCount): void {
  // A sign-out or another account signing in meanwhile makes this answer stale.
  if (state.account !== account) return;
  set({
    account,
    unreadCount: count.unread_count,
    unreadGameIds: count.unread_game_ids,
  });
}

function clearTrailing(): void {
  if (trailing !== null) {
    clearTimeout(trailing);
    trailing = null;
  }
}

async function fetchCount(): Promise<void> {
  const account = state.account;
  if (!account) return;
  lastRefreshAt = Date.now();
  try {
    const res = await apiFetch('/notifications/unread');
    if (res.ok) applyCount(account, (await res.json()) as NotificationCount);
  } catch {
    // Offline: the next focus, socket message or poll tries again.
  }
}

export const notificationStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getState(): NotificationState {
    return state;
  },

  /** Who is signed in. A different account starts from an empty count. */
  setAccount(account: string | null): void {
    if (state.account === account) return;
    clearTrailing();
    set({ ...EMPTY, account });
  },

  /** Fetch the count now, unless a fetch is already running. */
  refresh(): Promise<void> {
    if (!state.account) return Promise.resolve();
    if (!inFlight) {
      clearTrailing();
      inFlight = fetchCount().finally(() => {
        inFlight = null;
      });
    }
    return inFlight;
  },

  /** Fetch the count soon: at once if none was fetched lately, else once the spacing passes. */
  requestRefresh(): void {
    if (!state.account || trailing !== null) return;
    const wait = lastRefreshAt + REFRESH_SPACING_MS - Date.now();
    if (wait <= 0) {
      void notificationStore.refresh();
      return;
    }
    trailing = setTimeout(() => {
      trailing = null;
      void notificationStore.refresh();
    }, wait);
  },

  /** Marks the caller's own notices read. Resolves to an error text, or null. */
  async markRead(target: MarkReadTarget): Promise<string | null> {
    const account = state.account;
    if (!account) return 'Sign in to see your notifications.';
    try {
      const res = await apiFetch('/notifications/read', {
        method: 'POST',
        json: target,
      });
      if (!res.ok) {
        return await readErrorDetail(res, 'Could not update notifications.');
      }
      applyCount(account, (await res.json()) as NotificationCount);
      return null;
    } catch {
      return 'Could not reach the server.';
    }
  },

  /** Takes the count a feed page came with, for the account it was loaded for. */
  syncCount(account: string, count: NotificationCount): void {
    applyCount(account, count);
  },

  /** Clears everything (tests). */
  reset(): void {
    clearTrailing();
    inFlight = null;
    lastRefreshAt = 0;
    state = EMPTY;
  },
};

/**
 * One page of the signed-in player's notices, newest first. The caller passes its unread count
 * on with `notificationStore.syncCount`, once it has noted which count its list was loaded with.
 */
export async function loadNotificationFeed(
  offset = 0,
): Promise<{ feed: NotificationFeed | null; error: string | null }> {
  try {
    const res = await apiFetch('/notifications', { query: { offset } });
    if (!res.ok) {
      return {
        feed: null,
        error: await readErrorDetail(res, 'Unable to load notifications.'),
      };
    }
    return { feed: (await res.json()) as NotificationFeed, error: null };
  } catch {
    return { feed: null, error: 'Could not reach the server.' };
  }
}
