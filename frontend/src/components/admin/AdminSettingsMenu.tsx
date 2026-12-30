import { ChevronLeft, Clock, LogOut, Pencil, Play, Users } from 'lucide-react';
import type React from 'react';
import type { ReactNode } from 'react';
import { cx } from '../../utils/cx';
import displayStyles from '../header/DisplaySettings.module.css';
import popoverStyles from '../header/HeaderPopover.module.css';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import styles from './AdminSettingsMenu.module.css';

export interface AdminSettingsMenuProps {
  onOpenAdminTools?: () => void;
  onOpenPlayerManagement?: () => void;
  adminOverrideActive?: boolean;
  onToggleAdminOverride?: () => void;
  /** Whether the Turn and Clock Settings panel holds the right sidebar. */
  turnClockOpen?: boolean;
  /** Whether the Player Management panel holds the right sidebar. */
  playerManagementOpen?: boolean;
  /** Force-resolve the current phase and advance to the next turn. */
  onResolveTurn?: (event?: React.MouseEvent) => void;
  gameOver?: boolean;
  /** Leaves whichever admin mode is on (Edit Board asks first if edits are staged). */
  onExitAdmin?: () => void;
}

interface AdminModeOption {
  id: 'edit-board' | 'turn-clock' | 'player-management' | 'resolve-turn';
  testId: string;
  name: string;
  description: string;
  icon: ReactNode;
  active: boolean;
  disabled?: boolean;
  onSelect?: (event?: React.MouseEvent) => void;
}

export interface AdminSettingsOptionsProps extends AdminSettingsMenuProps {
  onBack?: () => void;
  /** Called before triggering an admin action so a parent popover can close. */
  onActionSelected?: () => void;
}

/**
 * The Administrator mode choices rendered inside the top bar `GameSettingsMenu`
 * "Administrator" subview.
 */
export function AdminSettingsOptions({
  onBack,
  onOpenAdminTools,
  onOpenPlayerManagement,
  adminOverrideActive = false,
  onToggleAdminOverride,
  turnClockOpen = false,
  playerManagementOpen = false,
  onResolveTurn,
  gameOver = false,
  onExitAdmin,
  onActionSelected,
}: AdminSettingsOptionsProps) {
  const anyModeActive =
    adminOverrideActive || turnClockOpen || playerManagementOpen;

  const options: AdminModeOption[] = [
    {
      id: 'edit-board',
      testId: 'btn-toggle-direct-edit',
      name: 'Edit Board',
      description: 'Move, spawn or destroy units and reassign territories.',
      icon: <Pencil size={18} />,
      active: adminOverrideActive,
      onSelect: onToggleAdminOverride,
    },
    {
      id: 'turn-clock',
      testId: 'btn-open-admin-console',
      name: 'Turn and Clock Settings',
      description: 'Revert a turn, set the season, or run the turn clock.',
      icon: <Clock size={18} />,
      active: turnClockOpen,
      onSelect: onOpenAdminTools,
    },
    {
      id: 'player-management',
      testId: 'btn-open-player-management',
      name: 'Player Management',
      description: 'Kick or ban seated players, or lift an active ban.',
      icon: <Users size={18} />,
      active: playerManagementOpen,
      onSelect: onOpenPlayerManagement,
    },
    {
      id: 'resolve-turn',
      testId: 'btn-admin-resolve-turn',
      name: 'Resolve Turn',
      description:
        'Force-resolve the current phase and advance to the next turn.',
      icon: <Play size={18} />,
      active: false,
      disabled: gameOver,
      onSelect: onResolveTurn,
    },
  ];

  return (
    <div className={popoverStyles.subview} data-testid="admin-settings-panel">
      <div className={popoverStyles.subviewHeader}>
        <div className={popoverStyles.subviewHeaderLeft}>
          {onBack && (
            <IconButton
              emphasis="ghost"
              size="sm"
              className={popoverStyles.subviewBackBtn}
              data-testid="game-settings-back"
              onClick={onBack}
              aria-label="Back"
              title="Back"
            >
              <ChevronLeft size={16} />
            </IconButton>
          )}
          <h2 className={popoverStyles.subviewTitle}>Administrator</h2>
        </div>
        {anyModeActive && onExitAdmin && (
          <Button
            variant="ghost"
            size="sm"
            className={popoverStyles.subviewHeaderAction}
            data-testid="btn-exit-admin-mode"
            onClick={() => {
              onActionSelected?.();
              onExitAdmin();
            }}
          >
            <LogOut size={13} />
            <span>Exit Admin Mode</span>
          </Button>
        )}
      </div>

      <div
        className={cx(
          displayStyles.displaySettingsGroup,
          styles.displayAdminActions,
        )}
        data-testid="display-settings-admin-group"
      >
        {options.map(
          (opt) =>
            opt.onSelect && (
              <button
                key={opt.id}
                type="button"
                data-testid={opt.testId}
                aria-pressed={opt.active}
                className={cx(
                  displayStyles.displayOptionCard,
                  styles.adminModeCard,
                )}
                data-active={opt.active}
                disabled={opt.disabled}
                onClick={(event) => {
                  onActionSelected?.();
                  if (!opt.active) opt.onSelect?.(event);
                }}
              >
                <span className={styles.adminModeIcon}>{opt.icon}</span>
                <span className={displayStyles.displayOptionText}>
                  <span className={displayStyles.displayOptionName}>
                    {opt.name}
                  </span>
                  <span className={displayStyles.displayOptionDescription}>
                    {opt.description}
                  </span>
                </span>
              </button>
            ),
        )}
      </div>
    </div>
  );
}
