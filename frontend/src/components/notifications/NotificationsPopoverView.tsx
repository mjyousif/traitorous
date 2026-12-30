import { CheckCheck, ChevronLeft } from 'lucide-react';
import type { AuthUser } from '../../types/diplomacy';
import popoverStyles from '../header/HeaderPopover.module.css';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { Spinner } from '../ui/Spinner';
import { NotificationList } from './NotificationList';
import styles from './NotificationsPopoverView.module.css';
import { useNotificationFeed } from './useNotificationFeed';

export interface NotificationsPopoverViewProps {
  user: AuthUser;
  onBack?: () => void;
  onOpenGame: (gameId: string) => void;
}

/**
 * Compact notifications list shown inline inside `AccountDropdownMenu`.
 */
export function NotificationsPopoverView({
  user,
  onBack,
  onOpenGame,
}: NotificationsPopoverViewProps) {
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

  return (
    <div
      className={popoverStyles.subview}
      data-testid="account-menu-notifications-panel"
    >
      <div className={popoverStyles.subviewHeader}>
        <div className={popoverStyles.subviewHeaderLeft}>
          {onBack && (
            <IconButton
              emphasis="ghost"
              size="sm"
              className={popoverStyles.subviewBackBtn}
              data-testid="account-menu-back"
              onClick={onBack}
              aria-label="Back"
              title="Back"
            >
              <ChevronLeft size={16} />
            </IconButton>
          )}
          <h2 className={popoverStyles.subviewTitle}>Notifications</h2>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className={popoverStyles.subviewHeaderAction}
          onClick={() => void markAllRead()}
          disabled={unreadCount === 0}
          data-testid="notifications-mark-all-read"
        >
          <CheckCheck size={13} />
          <span>Mark all read</span>
        </Button>
      </div>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <div className={styles.loading}>
          <Spinner size={18} />
        </div>
      ) : notices.length === 0 ? (
        <p className={styles.empty} data-testid="notifications-empty">
          Nothing yet. You will be told here when your orders are due and when a
          match ends.
        </p>
      ) : (
        <NotificationList
          notices={notices}
          styles={styles}
          listClassName={scrollbarStyles.thin}
          iconSize={14}
          onSelect={(notice) => {
            markNoticeRead(notice);
            onOpenGame(notice.game_id);
          }}
        />
      )}

      {hasMore && (
        <Button
          variant="ghost"
          size="sm"
          fullWidth
          onClick={() => void loadMore()}
          disabled={loadingMore}
          data-testid="notifications-load-more"
        >
          {loadingMore ? 'Loading…' : 'Show older'}
        </Button>
      )}
    </div>
  );
}
