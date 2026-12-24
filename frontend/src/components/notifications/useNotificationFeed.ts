import { useCallback, useEffect, useRef, useState } from 'react';
import { useNotificationState } from '../../hooks/useNotifications';
import {
  loadNotificationFeed,
  notificationStore,
} from '../../lib/notificationStore';
import type { AppNotification } from '../../types/notifications';

/**
 * Shared notification feed state for `NotificationsPage` and the in-menu
 * notifications subview inside `AccountDropdownMenu`.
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
        loadedCount.current = feed.unread_count;
        notificationStore.syncCount(forAccount, feed);
        setNotices(feed.notifications);
        setHasMore(feed.has_more);
        setError(null);
      } else {
        setError(err);
      }
      setLoading(false);
    },
    [isCurrentAccount],
  );

  useEffect(() => {
    if (account !== userId) return;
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
    setNotices((shown) =>
      shown.map((n) => (n.id === notice.id ? { ...n, read: true } : n)),
    );
    void notificationStore.markRead({ ids: [notice.id] });
  };

  const markAllRead = async () => {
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
