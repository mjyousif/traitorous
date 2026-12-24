import {
  Bell,
  ChevronRight,
  LogIn,
  LogOut,
  SlidersHorizontal,
  UserCog,
  User as UserIcon,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import {
  returnFocusToTrigger,
  useDismissableLayer,
} from '../../hooks/useDismissableLayer';
import { useNotificationState } from '../../hooks/useNotifications';
import { loadOwnAvatarUrl } from '../../lib/portraits';
import type { AuthUser } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { getInitials } from '../../utils/initials';
import { NotificationsPopoverView } from '../notifications/NotificationsPopoverView';
import { Button } from '../ui/Button';
import { CountBadge, countBadgeAnchor } from '../ui/CountBadge';
import { MenuItem } from '../ui/MenuItem';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import styles from './AccountDropdownMenu.module.css';
import popoverStyles from './HeaderPopover.module.css';

export interface AccountDropdownMenuProps {
  authUser: AuthUser | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenAccount?: () => void;
  /** Badge the trigger with the unread notification count. */
  unreadOnTrigger?: boolean;
  onOpenProfile?: () => void;
  onOpenDisplaySettings?: () => void;
  /** Opens a game when clicking a notification inside the menu. */
  onOpenNotificationGame?: (gameId: string) => void;
}

type AccountMenuView = 'main' | 'notifications';

/**
 * Top-bar account dropdown consolidating player identity, Notifications,
 * Account Settings, Display Settings, and Sign Out.
 */
export function AccountDropdownMenu({
  authUser,
  onSignIn,
  onSignOut,
  onOpenAccount,
  unreadOnTrigger = false,
  onOpenProfile,
  onOpenDisplaySettings,
  onOpenNotificationGame,
}: AccountDropdownMenuProps) {
  const { unreadCount } = useNotificationState();
  const [open, setOpen] = useState(false);
  const [menuView, setMenuView] = useState<AccountMenuView>('main');
  const [avatarState, setAvatarState] = useState<{
    userId: string;
    url: string | null;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const panelId = useId();

  const authUserId = authUser?.id ?? null;
  const avatarUrl =
    authUserId && avatarState?.userId === authUserId ? avatarState.url : null;

  useEffect(() => {
    if (!open || !authUserId) return;
    let cancelled = false;
    loadOwnAvatarUrl().then((url) => {
      if (!cancelled) setAvatarState({ userId: authUserId, url });
    });
    return () => {
      cancelled = true;
    };
  }, [open, authUserId]);

  const activeView: AccountMenuView =
    menuView === 'notifications' && !authUser ? 'main' : menuView;

  const closeMenu = () => {
    returnFocusToTrigger(rootRef, toggleRef);
    setOpen(false);
    setMenuView('main');
  };

  useDismissableLayer({
    open,
    rootRef,
    onDismiss: closeMenu,
    restoreFocusRef: toggleRef,
  });

  const triggerTitle = authUser ? authUser.displayName : 'Guest Mode';
  const trimmedFullName = authUser?.fullName?.trim() || '';
  const distinctPersonName =
    trimmedFullName && trimmedFullName !== authUser?.displayName
      ? trimmedFullName
      : null;

  const profileContent = authUser && (
    <>
      <div className={styles.accountProfileAvatar} aria-hidden="true">
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt=""
            className={styles.accountProfileAvatarImg}
            data-testid="account-menu-avatar-img"
          />
        ) : (
          <span data-testid="account-menu-avatar-initials">
            {getInitials(distinctPersonName || authUser.displayName)}
          </span>
        )}
      </div>
      <div className={styles.accountProfileIdentity}>
        {distinctPersonName && (
          <div
            className={styles.accountProfileName}
            data-testid="account-menu-name"
          >
            {distinctPersonName}
          </div>
        )}
        <div
          className={styles.accountProfileUsername}
          data-primary={!distinctPersonName}
          data-testid="account-menu-username"
        >
          @{authUser.displayName}
        </div>
        {authUser.email && (
          <div
            className={styles.accountProfileEmail}
            data-testid="account-menu-email"
          >
            {authUser.email}
          </div>
        )}
      </div>
    </>
  );

  return (
    <div className={popoverStyles.root} ref={rootRef}>
      <button
        ref={toggleRef}
        type="button"
        data-testid="account-menu-trigger"
        className={cx(
          popoverStyles.trigger,
          styles.accountMenuTrigger,
          unreadOnTrigger && countBadgeAnchor,
        )}
        data-open={open}
        data-signed-in={Boolean(authUser)}
        aria-label={
          authUser
            ? `Account and settings menu (${authUser.displayName})`
            : 'Guest menu'
        }
        title={triggerTitle}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? closeMenu() : setOpen(true))}
      >
        <UserIcon size={15} />
        {unreadOnTrigger && authUser && (
          <CountBadge
            count={unreadCount}
            max={9}
            placement="floating"
            size="xs"
            testId="account-menu-unread-count"
          />
        )}
      </button>

      {open && (
        <div
          id={panelId}
          className={cx(popoverStyles.panel, scrollbarStyles.thin)}
          data-surface="card"
          data-testid="account-menu-panel"
          role="dialog"
          aria-label={authUser ? 'Account and settings' : 'Guest menu'}
        >
          {activeView === 'notifications' && authUser ? (
            <div
              key="notifications"
              className={popoverStyles.view}
              data-view="notifications"
            >
              <NotificationsPopoverView
                user={authUser}
                onBack={() => setMenuView('main')}
                onOpenGame={(gameId) => {
                  closeMenu();
                  onOpenNotificationGame?.(gameId);
                }}
              />
            </div>
          ) : (
            <div key="main" className={popoverStyles.view} data-view="main">
              {authUser ? (
                onOpenProfile ? (
                  <MenuItem
                    className={styles.accountProfileHeader}
                    data-testid="account-menu-profile"
                    data-clickable="true"
                    aria-label={`View profile for ${authUser.displayName}`}
                    onClick={() => {
                      closeMenu();
                      onOpenProfile();
                    }}
                  >
                    {profileContent}
                  </MenuItem>
                ) : (
                  <div
                    className={styles.accountProfileHeader}
                    data-testid="account-menu-profile"
                  >
                    {profileContent}
                  </div>
                )
              ) : (
                <div
                  className={styles.accountProfileHeader}
                  data-testid="account-menu-profile"
                >
                  <div className={styles.accountProfileIdentity}>
                    <div
                      className={styles.accountProfileName}
                      data-testid="account-menu-name"
                    >
                      Guest Mode
                    </div>
                    <div className={styles.accountProfileEmail}>
                      Sign in to save settings and join matches.
                    </div>
                  </div>
                </div>
              )}

              <div className={popoverStyles.divider} />

              <div className={popoverStyles.menuList}>
                {authUser && (
                  <MenuItem
                    data-testid="account-menu-notifications"
                    onClick={() => setMenuView('notifications')}
                  >
                    <Bell size={15} />
                    <span>Notifications</span>
                    <CountBadge
                      count={unreadCount}
                      max={9}
                      testId="account-menu-notifications-count"
                    />
                    <ChevronRight
                      size={15}
                      className={popoverStyles.menuItemChevron}
                    />
                  </MenuItem>
                )}

                {authUser && onOpenAccount && (
                  <MenuItem
                    data-testid="account-menu-account-settings"
                    onClick={() => {
                      closeMenu();
                      onOpenAccount();
                    }}
                  >
                    <UserCog size={15} />
                    <span>Account Settings</span>
                  </MenuItem>
                )}

                {onOpenDisplaySettings && (
                  <MenuItem
                    data-testid="account-menu-display-settings"
                    onClick={() => {
                      closeMenu();
                      onOpenDisplaySettings?.();
                    }}
                  >
                    <SlidersHorizontal size={15} />
                    <span>Display Settings</span>
                  </MenuItem>
                )}
              </div>

              <div className={popoverStyles.divider} />

              {authUser ? (
                <button
                  type="button"
                  data-testid="account-menu-signout"
                  className={styles.signoutBtn}
                  onClick={() => {
                    closeMenu();
                    onSignOut();
                  }}
                >
                  <LogOut size={15} />
                  <span>Sign Out</span>
                </button>
              ) : (
                <Button
                  variant="primary"
                  fullWidth
                  data-testid="account-menu-signin"
                  className={styles.signinBtn}
                  onClick={() => {
                    closeMenu();
                    onSignIn();
                  }}
                >
                  <LogIn size={15} />
                  <span>Sign In / Register</span>
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
