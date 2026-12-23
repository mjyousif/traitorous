import { CheckCheck, Crown, LogIn, Scroll } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNotificationState } from '../../hooks/useNotifications';
import {
  loadNotificationFeed,
  notificationStore,
} from '../../lib/notificationStore';
import type { AuthUser } from '../../types/diplomacy';
import type { AppNotification } from '../../types/notifications';
import { cx } from '../../utils/cx';
import { relativeTime } from '../../utils/lobbyBrowse';
import { notificationText } from '../../utils/notificationText';
import { LobbyPageShell } from '../lobby/LobbyPageShell';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { Spinner } from '../ui/Spinner';
import styles from './NotificationsPage.module.css';

export interface NotificationsPageProps {
  user: AuthUser | null;
  onBackToLobby: () => void;
  onOpenAuth: (reason: string) => void;
  /** Opens the match a notice is about. */
  onOpenGame: (gameId: string) => void;
}

/**
 * `/notifications` (#683): the signed-in player's notices, newest first. Clicking one marks it
 * read and opens its match; Mark all read clears the bell. The list reloads whenever the bell's
 * count changes under it (a turn resolving elsewhere, or the match on screen being read).
 */
export function NotificationsPage({
  user,
  onOpenAuth,
  onOpenGame,
}: NotificationsPageProps) {
  return (
    <main
      className={cx(styles.page, scrollbarStyles.thin)}
      data-testid="notifications-page"
    >
      {!user ? (
        <LobbyPageShell
          title="Notifications"
          subtitle="Orders due, match conclusions, and campaign updates."
        >
          <div
            className={styles.stateCard}
            data-testid="notifications-auth-required"
          >
            <LogIn size={24} className={styles.goldAccent} />
            <h2>Sign In to See Your Notifications</h2>
            <p>
              Signed-in players are told here when their orders are due and when
              a match ends.
            </p>
            <Button
              variant="primary"
              onClick={() => onOpenAuth('Sign in to see your notifications.')}
            >
              <LogIn size={15} />
              <span>Sign In / Register</span>
            </Button>
          </div>
        </LobbyPageShell>
      ) : (
        <NotificationsFeed key={user.id} user={user} onOpenGame={onOpenGame} />
      )}
    </main>
  );
}

interface NotificationsFeedProps {
  user: AuthUser;
  onOpenGame: (gameId: string) => void;
}

function NotificationsFeed({ user, onOpenGame }: NotificationsFeedProps) {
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
    () =>
      mountedRef.current && notificationStore.getState().account === user.id,
    [user.id],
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
    if (account !== user.id) return;
    if (loadedCount.current === unreadCount) return;
    void reload(user.id);
  }, [user.id, account, unreadCount, reload]);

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
      notificationStore.syncCount(user.id, feed);
      setNotices((shown) => {
        const seen = new Set(shown.map((n) => n.id));
        return [...shown, ...feed.notifications.filter((n) => !seen.has(n.id))];
      });
      setHasMore(feed.has_more);
    } else {
      setError(err);
    }
  };

  const open = (notice: AppNotification) => {
    if (!notice.read) {
      setNotices((shown) =>
        shown.map((n) => (n.id === notice.id ? { ...n, read: true } : n)),
      );
      void notificationStore.markRead({ ids: [notice.id] });
    }
    onOpenGame(notice.game_id);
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

  const now = new Date();
  return (
    <LobbyPageShell
      title="Notifications"
      subtitle="Orders due, match conclusions, and campaign updates."
      headerActions={
        <Button
          variant="secondary"
          onClick={() => void markAllRead()}
          disabled={unreadCount === 0}
          data-testid="notifications-mark-all-read"
        >
          <CheckCheck size={15} />
          <span>Mark all read</span>
        </Button>
      }
    >
      <section className={styles.card} aria-label="Notifications feed">
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        {loading ? (
          <div className={styles.loading}>
            <Spinner />
          </div>
        ) : notices.length === 0 ? (
          <p className={styles.empty} data-testid="notifications-empty">
            Nothing yet. You will be told here when your orders are due and when
            a match ends.
          </p>
        ) : (
          <ul className={styles.list} data-testid="notifications-list">
            {notices.map((notice) => {
              const text = notificationText(notice, now);
              return (
                <li key={notice.id}>
                  <Button
                    variant="ghost"
                    fullWidth
                    className={styles.row}
                    data-unread={notice.read ? undefined : 'true'}
                    data-testid="notification-row"
                    onClick={() => open(notice)}
                  >
                    <span className={styles.rowIcon} aria-hidden="true">
                      {notice.kind === 'game_over' ? (
                        <Crown size={16} />
                      ) : (
                        <Scroll size={16} />
                      )}
                    </span>
                    <span className={styles.rowText}>
                      <span className={styles.rowTitle}>{text.title}</span>
                      <span className={styles.rowDetail}>{text.detail}</span>
                    </span>
                    <span className={styles.rowMeta}>
                      <time dateTime={notice.created_at}>
                        {relativeTime(notice.created_at, now.getTime())}
                      </time>
                      {!notice.read && (
                        <span
                          className={styles.unreadDot}
                          aria-label="Unread"
                          role="img"
                        />
                      )}
                    </span>
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        {hasMore && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void loadMore()}
            disabled={loadingMore}
            data-testid="notifications-load-more"
          >
            {loadingMore ? 'Loading…' : 'Show older'}
          </Button>
        )}
      </section>
    </LobbyPageShell>
  );
}
