import { Bell } from 'lucide-react';
import { useNotificationState } from '../../hooks/useNotifications';
import { cx } from '../../utils/cx';
import { CountBadge, countBadgeAnchor } from '../ui/CountBadge';
import { IconButton } from '../ui/IconButton';
import styles from './NotificationBell.module.css';

/** The bell shows up to this many; more reads "9+". */
export const BELL_MAX = 9;

export interface NotificationBellProps {
  onOpen: () => void;
  /** The notifications page is on screen. */
  active?: boolean;
  /** Phone top bar: the bar's ghost icon look and larger icon. */
  compact?: boolean;
  className?: string;
}

/** The top bar's bell (#683): how many notices are unread; opens the notifications page. */
export function NotificationBell({
  onOpen,
  active = false,
  compact = false,
  className,
}: NotificationBellProps) {
  const { unreadCount } = useNotificationState();
  const shown = unreadCount > BELL_MAX ? `${BELL_MAX}+` : String(unreadCount);
  const label =
    unreadCount > 0
      ? `Notifications, ${shown} unread`
      : 'Notifications, none unread';
  return (
    <IconButton
      emphasis="ghost"
      size={compact ? 'md' : 'sm'}
      className={cx(countBadgeAnchor, styles.bell, className)}
      data-testid="notification-bell"
      data-unread={unreadCount}
      onClick={onOpen}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      title="Notifications"
    >
      <Bell size={compact ? 18 : 16} aria-hidden="true" />
      <CountBadge
        count={unreadCount}
        max={BELL_MAX}
        placement="floating"
        size="xs"
        testId="notification-bell-count"
      />
    </IconButton>
  );
}
