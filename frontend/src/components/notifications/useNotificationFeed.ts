import { useCallback, useEffect, useRef, useState } from 'react';
import { useNotificationState } from '../../hooks/useNotifications';
import {
  loadNotificationFeed,
  notificationStore,
} from '../../lib/notificationStore';
import type { AppNotification } from '../../types/notifications';

function buildDevSampleNotices(): AppNotification[] {
  const now = Date.now();
  const nowSec = Math.floor(now / 1000);
  return [
    {
      id: 'dev-notice-1',
      kind: 'orders_due',
      game_id: 'dev_one_turn_win',
      game_name: 'Final Push to 18 SCs',
      turn: 'Fall 1906 Movement',
      power_name: 'France',
      deadline: nowSec + 6 * 3600,
      winner_name: null,
      read: false,
      created_at: new Date(now - 12 * 60 * 1000).toISOString(),
    },
    {
      id: 'dev-notice-2',
      kind: 'game_over',
      game_id: 'dev_solo_win',
      game_name: 'Congress of Vienna',
      turn: 'Fall 1908 Movement',
      power_name: 'Austria',
      deadline: null,
      winner_name: 'France',
      read: false,
      created_at: new Date(now - 3 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: 'dev-notice-3',
      kind: 'orders_due',
      game_id: 'dev_draw',
      game_name: 'Concert of Europe',
      turn: 'Spring 1903 Movement',
      power_name: 'Germany',
      deadline: null,
      winner_name: null,
      read: true,
      created_at: new Date(now - 26 * 60 * 60 * 1000).toISOString(),
    },
  ];
}

/**
 * Shared notification feed state for `NotificationsPage` and the in-menu
 * notifications subview inside `GameSettingsMenu`.
 */
export function useNotificationFeed(userId: string) {
  const { unreadCount, account } = useNotificationState();
  const [notices, setNotices] = useState<AppNotification[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The unread count the list on screen was loaded with.
  const loadedCount = useRef<number | null>(null);
  const usingDevSamplesRef = useRef(false);
  const mountedRef = useRef(true);
  const feedSeqRef = useRef(0);
  const moreSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isCurrentAccount = useCallback(
    () => mountedRef.current && notificationStore.getState().account === userId,
    [userId],
  );

  const reload = useCallback(
    async (forAccount: string) => {
      const seq = ++feedSeqRef.current;
      const { feed, error: err } = await loadNotificationFeed(0);
      if (seq !== feedSeqRef.current || !isCurrentAccount()) return;
      if (feed) {
        const useDevSamples =
          import.meta.env.MODE === 'development' &&
          feed.notifications.length === 0;
        if (useDevSamples) {
          usingDevSamplesRef.current = true;
          const resolvedNotices = buildDevSampleNotices();
          const resolvedUnread = resolvedNotices.filter((n) => !n.read).length;
          loadedCount.current = resolvedUnread;
          notificationStore.syncCount(forAccount, {
            unread_count: resolvedUnread,
            unread_game_ids: resolvedNotices
              .filter((n) => !n.read)
              .map((n) => n.game_id),
          });
          setNotices(resolvedNotices);
          setHasMore(false);
          setError(null);
        } else {
          usingDevSamplesRef.current = false;
          loadedCount.current = feed.unread_count;
          notificationStore.syncCount(forAccount, feed);
          setNotices(feed.notifications);
          setHasMore(feed.has_more);
          setError(null);
        }
      } else {
        setError(err);
      }
      setLoading(false);
    },
    [isCurrentAccount],
  );

  useEffect(() => {
    if (account !== userId) return;
    if (usingDevSamplesRef.current) return;
    if (loadedCount.current === unreadCount) return;
    void reload(userId);
  }, [userId, account, unreadCount, reload]);

  const loadMore = async () => {
    const seq = ++feedSeqRef.current;
    const moreSeq = ++moreSeqRef.current;
    setLoadingMore(true);
    const { feed, error: err } = await loadNotificationFeed(notices.length);
    // Clear the flag even when a reload overtook this page, but never for an older request.
    if (moreSeq === moreSeqRef.current) setLoadingMore(false);
    if (seq !== feedSeqRef.current || !isCurrentAccount()) return;
    if (feed) {
      loadedCount.current = feed.unread_count;
      notificationStore.syncCount(userId, feed);
      setNotices((shown) => {
        const seen = new Set(shown.map((n) => n.id));
        return [...shown, ...feed.notifications.filter((n) => !seen.has(n.id))];
      });
      setHasMore(feed.has_more);
    } else {
      setError(err);
    }
  };

  const markNoticeRead = (notice: AppNotification) => {
    if (notice.read) return;
    const next = notices.map((n) =>
      n.id === notice.id ? { ...n, read: true } : n,
    );
    setNotices(next);
    if (usingDevSamplesRef.current) {
      const unread = next.filter((n) => !n.read);
      loadedCount.current = unread.length;
      notificationStore.syncCount(userId, {
        unread_count: unread.length,
        unread_game_ids: unread.map((n) => n.game_id),
      });
    } else {
      void notificationStore.markRead({ ids: [notice.id] });
    }
  };

  const markAllRead = async () => {
    if (usingDevSamplesRef.current) {
      loadedCount.current = 0;
      notificationStore.syncCount(userId, {
        unread_count: 0,
        unread_game_ids: [],
      });
      setNotices((shown) => shown.map((n) => ({ ...n, read: true })));
      return;
    }
    const err = await notificationStore.markRead({ all: true });
    if (!isCurrentAccount()) return;
    if (err) {
      setError(err);
      return;
    }
    setNotices((shown) => shown.map((n) => ({ ...n, read: true })));
  };

  return {
    unreadCount,
    notices,
    hasMore,
    loading,
    loadingMore,
    error,
    loadMore,
    markNoticeRead,
    markAllRead,
  };
}
