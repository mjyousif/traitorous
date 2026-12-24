import { CheckCheck, LogIn } from 'lucide-react';
import type { AuthUser } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { LobbyPageShell } from '../lobby/LobbyPageShell';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { Spinner } from '../ui/Spinner';
import { NotificationList } from './NotificationList';
import styles from './NotificationsPage.module.css';
import { useNotificationFeed } from './useNotificationFeed';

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
  const {
    unreadCount,
    notices,
    hasMore,
    loading,
    loadingMore,
    error,
    loadMore,
    markNoticeRead,
    markAllRead,
  } = useNotificationFeed(user.id);

  const open = (notice: (typeof notices)[number]) => {
    markNoticeRead(notice);
    onOpenGame(notice.game_id);
  };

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
          <NotificationList
            notices={notices}
            styles={styles}
            showUnreadDot
            onSelect={open}
          />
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
