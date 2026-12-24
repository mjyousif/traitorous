import { Crown, Scroll } from 'lucide-react';
import type { AppNotification } from '../../types/notifications';
import { cx } from '../../utils/cx';
import { relativeTime } from '../../utils/lobbyBrowse';
import { notificationText } from '../../utils/notificationText';
import { Button } from '../ui/Button';

export interface NotificationListProps {
  notices: AppNotification[];
  styles: Record<string, string>;
  listClassName?: string;
  iconSize?: number;
  showUnreadDot?: boolean;
  onSelect: (notice: AppNotification) => void;
}

/**
 * Shared notification feed list used by both `NotificationsPage` and `NotificationsPopoverView`.
 */
export function NotificationList({
  notices,
  styles,
  listClassName,
  iconSize = 16,
  showUnreadDot = false,
  onSelect,
}: NotificationListProps) {
  const now = new Date();
  return (
    <ul
      className={cx(styles.list, listClassName)}
      data-testid="notifications-list"
    >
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
              onClick={() => onSelect(notice)}
            >
              <span className={styles.rowIcon} aria-hidden="true">
                {notice.kind === 'game_over' ? (
                  <Crown size={iconSize} />
                ) : (
                  <Scroll size={iconSize} />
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
                {showUnreadDot && styles.unreadDot && !notice.read && (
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
  );
}
