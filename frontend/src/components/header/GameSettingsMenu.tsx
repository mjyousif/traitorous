import {
  Check,
  ChevronLeft,
  ChevronRight,
  Crown,
  Flag,
  FlaskConical,
  Link,
  RotateCcw,
  Save,
  Trash2,
  Undo2,
  Wrench,
} from 'lucide-react';
import type React from 'react';
import { useId, useRef, useState } from 'react';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import {
  returnFocusToTrigger,
  useDismissableLayer,
} from '../../hooks/useDismissableLayer';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { isGameOver } from '../../utils/gameOver';
import { gameLink } from '../../utils/gameRoute';
import { AdminSettingsOptions } from '../admin/AdminSettingsMenu';
import { MenuItem } from '../ui/MenuItem';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { GameMenuSwitcher } from './GameMenuSwitcher';
import styles from './GameSettingsMenu.module.css';
import popoverStyles from './HeaderPopover.module.css';

export interface GameSettingsMenuProps {
  viewMode: 'lobby' | 'sandbox' | 'multiplayer';
  matchSummary?: MultiplayerGameSummary | null;
  activeGameId?: string;
  myGames?: MultiplayerGameSummary[];
  authUser?: AuthUser | null;
  onSelectGame?: (game: MultiplayerGameSummary) => void;
  playerPower?: Power | null;
  onSaveSandbox?: () => void;
  onResetSandbox?: (event?: React.MouseEvent) => void;
  onDeleteSandbox?: (event?: React.MouseEvent) => void;
  onReturnToPreviousGame?: () => void;
  onSurrenderClick?: () => void;
  isSurrendered?: boolean;
  isGameCreator?: boolean;
  onOpenAdminTools?: () => void;
  onOpenPlayerManagement?: () => void;
  adminOverrideActive?: boolean;
  onToggleAdminOverride?: () => void;
  turnClockOpen?: boolean;
  playerManagementOpen?: boolean;
  onResolveTurn?: (event?: React.MouseEvent) => void;
  gameOver?: boolean;
  onExitAdmin?: () => void;
}

type GameMenuView = 'main' | 'admin';

function isFinishedGame(game: MultiplayerGameSummary): boolean {
  return !game.is_sandbox && (game.status === 'completed' || isGameOver(game));
}

/**
 * Top-bar "Game Settings" dropdown holding Copy game link (in a multiplayer match, for
 * players and spectators alike), Open in Local Sandbox (when not already in Solo Sandbox), Administrator (for the game creator while on a board), and Surrender
 * (in a live multiplayer seat). Trigger displays a flask in Solo Sandbox and a crown in games.
 */
export function GameSettingsMenu({
  viewMode,
  matchSummary = null,
  activeGameId,
  myGames = [],
  authUser = null,
  onSelectGame,
  playerPower = null,
  onSaveSandbox,
  onResetSandbox,
  onDeleteSandbox,
  onReturnToPreviousGame,
  onSurrenderClick,
  isSurrendered = false,
  isGameCreator = false,
  onOpenAdminTools,
  onOpenPlayerManagement,
  adminOverrideActive = false,
  onToggleAdminOverride,
  turnClockOpen = false,
  playerManagementOpen = false,
  onResolveTurn,
  gameOver = false,
  onExitAdmin,
}: GameSettingsMenuProps) {
  const [open, setOpen] = useState(false);
  const [menuView, setMenuView] = useState<GameMenuView>('main');
  const [changeGameOpen, setChangeGameOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const panelId = useId();

  const isSandbox = viewMode === 'sandbox';
  const isDraftSandbox =
    isSandbox && (!matchSummary || Boolean(matchSummary.is_draft));
  const subtitle = isDraftSandbox
    ? null
    : (matchSummary?.name ?? 'Current Game');
  const isFinished =
    !isSandbox &&
    (gameOver || (matchSummary ? isFinishedGame(matchSummary) : false));
  const gameTypeLabel = isSandbox
    ? 'Sandbox'
    : isFinished
      ? 'Concluded'
      : 'Live';
  const saveSandboxLabel =
    viewMode === 'multiplayer'
      ? 'Save as Sandbox'
      : isDraftSandbox
        ? 'Save Sandbox'
        : 'Save as New Sandbox';
  const showPowerFlag =
    !isSandbox && viewMode === 'multiplayer' && Boolean(playerPower);
  // The link holds only the game id; a private match asks whoever opens it for the passcode.
  const linkGameId =
    viewMode === 'multiplayer'
      ? (matchSummary?.game_id ?? activeGameId ?? null) || null
      : null;
  const { copied, failed, copy } = useCopyFeedback();
  const linkCopied = copied === 'link';
  const linkCopyFailed = failed === 'link';
  const showAdmin = viewMode !== 'lobby' && isGameCreator;
  const showSaveSandbox = viewMode !== 'lobby' && Boolean(onSaveSandbox);
  const showResetSandbox = isSandbox && Boolean(onResetSandbox);
  const showDeleteSandbox =
    isSandbox && !isDraftSandbox && Boolean(onDeleteSandbox);
  const showReturnPrevious = isSandbox && Boolean(onReturnToPreviousGame);
  const switchableGames = myGames.filter((game) => !isFinishedGame(game));
  const showSurrender =
    viewMode === 'multiplayer' &&
    Boolean(onSurrenderClick) &&
    !isSurrendered &&
    !isFinished;
  const anyAdminModeActive =
    showAdmin && (adminOverrideActive || turnClockOpen || playerManagementOpen);

  // Reset subview during render if Administrator is no longer available.
  const activeView: GameMenuView =
    menuView === 'admin' && !showAdmin ? 'main' : menuView;

  const closeMenu = () => {
    returnFocusToTrigger(rootRef, toggleRef);
    setOpen(false);
    setMenuView('main');
    setChangeGameOpen(false);
  };

  useDismissableLayer({
    open,
    rootRef,
    onDismiss: closeMenu,
    restoreFocusRef: toggleRef,
  });

  return (
    <div className={popoverStyles.root} ref={rootRef}>
      <button
        ref={toggleRef}
        type="button"
        data-testid="game-settings-trigger"
        className={cx(popoverStyles.trigger, styles.gameSettingsTrigger)}
        data-open={open}
        data-solo-sandbox={isSandbox}
        data-icon={isSandbox ? 'flask' : 'crown'}
        data-admin-active={anyAdminModeActive}
        aria-label="Game Settings"
        title="Game Settings"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? closeMenu() : setOpen(true))}
      >
        {isSandbox ? <FlaskConical size={15} /> : <Crown size={15} />}
      </button>

      {open && (
        <div
          id={panelId}
          className={cx(
            popoverStyles.panel,
            styles.gameSettingsPanel,
            scrollbarStyles.thin,
          )}
          data-surface="card"
          data-testid="game-settings-panel"
          role="dialog"
          aria-label="Game Settings"
        >
          {activeView === 'admin' ? (
            <div key="admin" className={popoverStyles.view} data-view="admin">
              <button
                type="button"
                data-testid="game-settings-back"
                className={cx(
                  popoverStyles.subviewBackBtn,
                  styles.gameSubviewBack,
                )}
                onClick={() => setMenuView('main')}
              >
                <ChevronLeft size={15} />
                <span>Back</span>
              </button>
              <div data-testid="admin-settings-panel">
                <AdminSettingsOptions
                  onOpenAdminTools={onOpenAdminTools}
                  onOpenPlayerManagement={onOpenPlayerManagement}
                  adminOverrideActive={adminOverrideActive}
                  onToggleAdminOverride={onToggleAdminOverride}
                  turnClockOpen={turnClockOpen}
                  playerManagementOpen={playerManagementOpen}
                  onResolveTurn={onResolveTurn}
                  gameOver={gameOver}
                  onExitAdmin={onExitAdmin}
                  onActionSelected={closeMenu}
                />
              </div>
            </div>
          ) : (
            <div key="main" className={popoverStyles.view} data-view="main">
              <GameMenuSwitcher
                subtitle={subtitle}
                gameTypeLabel={gameTypeLabel}
                isSandbox={isSandbox}
                isFinished={isFinished}
                showPowerFlag={showPowerFlag}
                playerPower={playerPower}
                open={changeGameOpen}
                onToggle={() => setChangeGameOpen((isOpen) => !isOpen)}
                games={switchableGames}
                activeGameId={activeGameId}
                authUser={authUser}
                viewMode={viewMode}
                onSelectGame={(game) => {
                  closeMenu();
                  const isCurrent =
                    viewMode !== 'lobby' && activeGameId === game.game_id;
                  if (!isCurrent) onSelectGame?.(game);
                }}
              />

              <div
                className={cx(popoverStyles.divider, styles.gameHeaderDivider)}
              />

              <div className={cx(popoverStyles.menuList, styles.gameMenuList)}>
                {linkGameId && (
                  <MenuItem
                    data-testid="game-settings-copy-link"
                    onClick={() => copy(gameLink(linkGameId), 'link')}
                  >
                    {linkCopied ? <Check size={15} /> : <Link size={15} />}
                    <span aria-live="polite">
                      {linkCopied
                        ? 'Link copied'
                        : linkCopyFailed
                          ? 'Copy failed'
                          : 'Copy Game Link'}
                    </span>
                  </MenuItem>
                )}

                {showAdmin && (
                  <MenuItem
                    data-testid="game-settings-admin-settings"
                    data-admin-active={anyAdminModeActive}
                    tone={anyAdminModeActive ? 'danger' : 'default'}
                    active={anyAdminModeActive}
                    onClick={() => setMenuView('admin')}
                  >
                    <Wrench size={15} />
                    <span>Administrator</span>
                    {anyAdminModeActive && (
                      <span
                        className={styles.gameMenuBadge}
                        data-variant="danger"
                      >
                        Active
                      </span>
                    )}
                    <ChevronRight
                      size={15}
                      className={cx(
                        popoverStyles.menuItemChevron,
                        styles.gameMenuChevron,
                      )}
                    />
                  </MenuItem>
                )}

                {showSaveSandbox && (
                  <MenuItem
                    data-testid="game-settings-save-sandbox"
                    onClick={() => {
                      closeMenu();
                      onSaveSandbox?.();
                    }}
                  >
                    <Save size={15} />
                    <span>{saveSandboxLabel}</span>
                  </MenuItem>
                )}

                {showResetSandbox && (
                  <MenuItem
                    data-testid="game-settings-reset-sandbox"
                    onClick={(event) => {
                      closeMenu();
                      onResetSandbox?.(event);
                    }}
                  >
                    <RotateCcw size={15} />
                    <span>Reset Sandbox</span>
                  </MenuItem>
                )}

                {showDeleteSandbox && (
                  <MenuItem
                    data-testid="game-settings-delete-sandbox"
                    tone="danger"
                    onClick={(event) => {
                      closeMenu();
                      onDeleteSandbox?.(event);
                    }}
                  >
                    <Trash2 size={15} />
                    <span>Delete Sandbox</span>
                  </MenuItem>
                )}

                {showReturnPrevious && (
                  <MenuItem
                    data-testid="game-settings-return-previous"
                    onClick={() => {
                      closeMenu();
                      onReturnToPreviousGame?.();
                    }}
                  >
                    <Undo2 size={15} />
                    <span>Return to Previous Game</span>
                  </MenuItem>
                )}

                {showSurrender && (
                  <>
                    {(linkGameId || showSaveSandbox || showAdmin) && (
                      <div
                        className={cx(
                          popoverStyles.divider,
                          styles.gameMenuDivider,
                        )}
                      />
                    )}
                    <MenuItem
                      data-testid="game-settings-surrender"
                      tone="danger"
                      onClick={() => {
                        closeMenu();
                        onSurrenderClick?.();
                      }}
                    >
                      <Flag size={15} />
                      <span>Surrender</span>
                    </MenuItem>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
