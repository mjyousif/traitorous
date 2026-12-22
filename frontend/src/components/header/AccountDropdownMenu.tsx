import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  Check,
  ChevronDown,
  FlaskConical,
  LogIn,
  LogOut,
  Map as MapIcon,
  ScrollText,
  ShieldCheck,
  SlidersHorizontal,
  UserCircle,
  UserCog,
  User as UserIcon,
} from 'lucide-react';
import { useId, useRef, useState } from 'react';
import {
  returnFocusToTrigger,
  useDismissableLayer,
} from '../../hooks/useDismissableLayer';
import { useNotificationState } from '../../hooks/useNotifications';
import type { AuthUser, MultiplayerGameSummary } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { describeMyGame, myPowerIn } from '../../utils/heroGame';
import {
  isBoardView,
  PRIVACY_PATH,
  TERMS_PATH,
  type ViewMode,
} from '../../utils/viewMode';
import { Button } from '../ui/Button';
import { CountBadge, countBadgeAnchor } from '../ui/CountBadge';
import { MenuItem } from '../ui/MenuItem';
import { PowerFlag } from '../ui/PowerFlag';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import styles from './AccountDropdownMenu.module.css';
import popoverStyles from './HeaderPopover.module.css';

export interface AccountDropdownMenuProps {
  viewMode: ViewMode;
  activeGameId?: string;
  activeGameSummary: MultiplayerGameSummary | null;
  myGames?: MultiplayerGameSummary[];
  authUser: AuthUser | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenAccount?: () => void;
  /** Opens the notifications page (#683); shown when signed in. */
  onOpenNotifications?: () => void;
  /** Where the top bar has no room for the bell (a phone on a board): badge the trigger with
   * the unread count instead. */
  unreadOnTrigger?: boolean;
  /** Opens the public Statistics page; shown to guests too. */
  onOpenStats?: () => void;
  onOpenProfile?: () => void;
  onOpenDisplaySettings?: () => void;
  onSelectGame?: (game: MultiplayerGameSummary) => void;
  onOpenStudio?: () => void;
}

/**
 * Top-bar account dropdown consolidating player identity, Display Settings,
 * Switch Game switcher (including Solo Sandbox), and Sign Out.
 */
export function AccountDropdownMenu({
  viewMode,
  activeGameId,
  activeGameSummary,
  myGames = [],
  authUser,
  onSignIn,
  onSignOut,
  onOpenAccount,
  onOpenNotifications,
  unreadOnTrigger = false,
  onOpenStats,
  onOpenProfile,
  onOpenDisplaySettings,
  onSelectGame,
  onOpenStudio,
}: AccountDropdownMenuProps) {
  const { unreadCount } = useNotificationState();
  const showNotifications = Boolean(authUser && onOpenNotifications);
  const [open, setOpen] = useState(false);
  const [changeGameOpen, setChangeGameOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const panelId = useId();

  const inGame = isBoardView(viewMode);

  const closeMenu = () => {
    returnFocusToTrigger(rootRef, toggleRef);
    setOpen(false);
    setChangeGameOpen(false);
  };

  useDismissableLayer({
    open,
    rootRef,
    onDismiss: closeMenu,
    restoreFocusRef: toggleRef,
  });

  const currentGameLabel =
    viewMode === 'lobby'
      ? 'Lobby'
      : viewMode === 'profile'
        ? 'Profile'
        : viewMode === 'settings'
          ? 'Settings'
          : viewMode === 'notifications'
            ? 'Notifications'
            : viewMode === 'stats'
              ? 'Statistics'
              : viewMode === 'privacy'
                ? 'Privacy Policy'
                : viewMode === 'terms'
                  ? 'Terms of Service'
                  : viewMode === 'studio'
                    ? 'Map Studio'
                    : viewMode === 'newGame'
                      ? 'New Game'
                      : (activeGameSummary?.name ?? 'Current Match');

  const triggerTitle = authUser ? authUser.displayName : 'Guest Mode';
  const trimmedFullName = authUser?.fullName?.trim() || '';
  const distinctPersonName =
    trimmedFullName && trimmedFullName !== authUser?.displayName
      ? trimmedFullName
      : null;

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
        {unreadOnTrigger && showNotifications && (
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
          <div className={popoverStyles.view} data-view="main">
            <div
              className={styles.accountProfileHeader}
              data-testid="account-menu-profile"
            >
              {authUser ? (
                <>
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
                </>
              ) : (
                <>
                  <div
                    className={styles.accountProfileName}
                    data-testid="account-menu-name"
                  >
                    Guest Mode
                  </div>
                  <div className={styles.accountProfileEmail}>
                    Sign in to save settings and join matches.
                  </div>
                </>
              )}
            </div>

            <div className={popoverStyles.divider} />

            <div className={popoverStyles.menuList}>
              {authUser && onOpenProfile && (
                <MenuItem
                  data-testid="account-menu-my-profile"
                  onClick={() => {
                    closeMenu();
                    onOpenProfile();
                  }}
                >
                  <UserCircle size={15} />
                  <span>My Profile</span>
                </MenuItem>
              )}

              {showNotifications && onOpenNotifications && (
                <MenuItem
                  data-testid="account-menu-notifications"
                  onClick={() => {
                    closeMenu();
                    onOpenNotifications();
                  }}
                >
                  <Bell size={15} />
                  <span>Notifications</span>
                  <CountBadge
                    count={unreadCount}
                    max={9}
                    testId="account-menu-notifications-count"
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

              {onOpenStats && (
                <MenuItem
                  data-testid="account-menu-stats"
                  onClick={() => {
                    closeMenu();
                    onOpenStats();
                  }}
                >
                  <BarChart3 size={15} />
                  <span>Statistics</span>
                </MenuItem>
              )}

              <MenuItem
                href={PRIVACY_PATH}
                target="_blank"
                rel="noopener"
                data-testid="account-menu-privacy"
                onClick={closeMenu}
              >
                <ShieldCheck size={15} />
                <span>Privacy Policy</span>
              </MenuItem>

              <MenuItem
                href={TERMS_PATH}
                target="_blank"
                rel="noopener"
                data-testid="account-menu-terms"
                onClick={closeMenu}
              >
                <ScrollText size={15} />
                <span>Terms of Service</span>
              </MenuItem>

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

              {onOpenStudio && (
                <MenuItem
                  data-testid="account-menu-studio"
                  onClick={() => {
                    closeMenu();
                    onOpenStudio();
                  }}
                >
                  <MapIcon size={15} />
                  <span>Map Creator Studio</span>
                </MenuItem>
              )}

              <MenuItem
                data-testid="account-menu-change-game"
                className={styles.accountMenuItem}
                data-expanded={changeGameOpen}
                aria-expanded={changeGameOpen}
                onClick={() => setChangeGameOpen((isOpen) => !isOpen)}
              >
                <ArrowLeftRight size={15} />
                <span className={styles.menuItemTitle}>Switch Game</span>
                <span
                  className={styles.menuItemSubtext}
                  data-testid="switch-game-current"
                >
                  {currentGameLabel}
                </span>
                <ChevronDown
                  size={15}
                  className={cx(
                    popoverStyles.menuItemChevron,
                    styles.accountMenuChevron,
                  )}
                />
              </MenuItem>

              {changeGameOpen && (
                <div
                  className={cx(styles.changeGameList, scrollbarStyles.thin)}
                  data-testid="change-game-list"
                >
                  {myGames.map((game) => {
                    const copy = describeMyGame(game, authUser);
                    const power = myPowerIn(game, authUser);
                    const isCurrent = inGame && activeGameId === game.game_id;
                    return (
                      <button
                        key={game.game_id}
                        type="button"
                        data-testid={`change-game-item-${game.game_id}`}
                        className={styles.changeGameItem}
                        data-current={isCurrent}
                        onClick={() => {
                          closeMenu();
                          if (!isCurrent) onSelectGame?.(game);
                        }}
                      >
                        <span className={styles.changeGameIcon}>
                          {game.is_sandbox || !power ? (
                            <FlaskConical size={14} />
                          ) : (
                            <PowerFlag power={power} width={18} height={12} />
                          )}
                        </span>
                        <span className={styles.changeGameText}>
                          <span className={styles.changeGameName}>
                            {game.name}
                          </span>
                          <span className={styles.changeGameMeta}>
                            {copy.turn} · {copy.status}
                          </span>
                        </span>
                        {isCurrent && (
                          <span className={styles.changeGameCurrentBadge}>
                            <Check size={11} />
                            Current
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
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
        </div>
      )}
    </div>
  );
}
