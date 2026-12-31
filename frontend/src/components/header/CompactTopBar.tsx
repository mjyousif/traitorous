import {
  ArrowLeft,
  BarChart3,
  Map as MapIcon,
  Menu,
  Redo2,
  Search,
  Undo2,
} from 'lucide-react';
import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import { isBoardView } from '../../utils/viewMode';

import { BrandEmblem } from '../ui/BrandEmblem';
import { IconButton } from '../ui/IconButton';
import { AccountDropdownMenu } from './AccountDropdownMenu';
import styles from './CompactTopBar.module.css';
import { GameSettingsMenu } from './GameSettingsMenu';
import { StudioSettingsMenu } from './StudioSettingsMenu';
import { StudioStepDropdown } from './StudioStepDropdown';
import { TopBarTurnClock } from './TopBarTurnClock';
import type { TopHeaderProps } from './TopHeader';
import { TurnChronicle } from './TurnChronicle';

export interface CompactTopBarProps extends TopHeaderProps {
  /** In a game, ≡ opens the tools drawer. */
  toolsOpen?: boolean;
  onToggleTools?: () => void;
  /** So the drawer can hand focus back to ≡ when it closes. */
  toolsToggleRef?: React.Ref<HTMLButtonElement>;
}

/**
 * The phone top bar: shares `TurnChronicle`, `GameSettingsMenu`, and `AccountDropdownMenu`
 * with the desktop `TopHeader`, plus the lobby back button and `≡` tools-drawer toggle.
 */
export function CompactTopBar({
  viewMode,
  inWaitingRoom = false,
  turn,
  winner,
  drawPowers = [],
  onBackToLobby,
  onSaveSandbox,
  onResetSandbox,
  onDeleteSandbox,
  onReturnToPreviousGame,
  onSurrenderClick,
  isSurrendered = false,
  matchSummary,
  activeGameId,
  myGames,
  onSelectGame,
  playerPower,
  onOpenDisplaySettings,
  isGameCreator = false,
  onOpenAdminTools,
  onOpenPlayerManagement,
  adminOverrideActive = false,
  onToggleAdminOverride,
  turnClockOpen = false,
  playerManagementOpen = false,
  onResolveTurn,
  onExitAdmin,
  authUser,
  onSignIn,
  onSignOut,
  onOpenAccount,
  historyEntries,
  historyViewIndex,
  historyLocked = false,
  onSelectHistoryTurn,
  onStepHistoryTurn,
  onOpenGameOverModal,
  onOpenSearch,
  onOpenProfile,
  studioHeader = null,
  playtestReturnMapId,
  onReturnToStudio,
  turnClock,
  sandboxMode = false,
  toolsOpen = false,
  onToggleTools,
  toolsToggleRef,
}: CompactTopBarProps) {
  const inGame = isBoardView(viewMode) && !inWaitingRoom;
  const gameOver = Boolean(winner) || drawPowers.length > 0;
  const inProfile = viewMode === 'profile';
  const inSettings = viewMode === 'settings';
  const inNotifications = viewMode === 'notifications';
  const inStats = viewMode === 'stats';
  const inPrivacy = viewMode === 'privacy';
  const inTerms = viewMode === 'terms';
  const inStudio = viewMode === 'studio';
  const inNewGame = viewMode === 'newGame';

  return (
    <header className={styles.compactTopBar} data-testid="compact-top-bar">
      {inGame ? (
        <>
          <IconButton
            emphasis="ghost"
            className={styles.compactNavBtn}
            data-testid="compact-back-lobby-btn"
            onClick={onBackToLobby}
            aria-label="Back to lobby"
          >
            <ArrowLeft size={20} />
          </IconButton>

          {onToggleTools && (
            <IconButton
              ref={toolsToggleRef}
              emphasis="ghost"
              className={styles.compactNavBtn}
              data-testid="compact-tools-toggle"
              onClick={onToggleTools}
              aria-label={toolsOpen ? 'Close tools' : 'Tools'}
              aria-expanded={toolsOpen}
            >
              <Menu size={20} />
            </IconButton>
          )}

          {turn && (
            <TurnChronicle
              turn={turn}
              entries={historyEntries}
              viewIndex={historyViewIndex}
              locked={historyLocked}
              sandboxMode={sandboxMode}
              onSelect={onSelectHistoryTurn}
              onStep={onStepHistoryTurn}
            />
          )}

          {!gameOver && turnClock && <TopBarTurnClock {...turnClock} />}

          {gameOver && (
            <IconButton
              data-testid="game-over-pill"
              data-result={winner ? 'solo' : 'draw'}
              onClick={onOpenGameOverModal}
              aria-label={
                winner
                  ? `${getPowerMeta(winner).shortName} wins. View match summary.`
                  : 'The game ended in a draw. View match summary.'
              }
              title={
                winner
                  ? `${getPowerMeta(winner).shortName} wins — View Match Summary`
                  : 'Draw — View Match Summary'
              }
            >
              <BarChart3 size={15} />
            </IconButton>
          )}
        </>
      ) : inStudio && studioHeader ? (
        <>
          <IconButton
            emphasis="ghost"
            className={styles.compactNavBtn}
            data-testid="compact-back-lobby-btn"
            onClick={onBackToLobby}
            aria-label="Back to lobby"
          >
            <ArrowLeft size={20} />
          </IconButton>
          <StudioStepDropdown studio={studioHeader} />
        </>
      ) : inProfile ||
        inSettings ||
        inNotifications ||
        inStats ||
        inPrivacy ||
        inTerms ||
        inStudio ||
        inNewGame ||
        inWaitingRoom ? (
        <>
          <IconButton
            emphasis="ghost"
            data-testid="compact-back-lobby-btn"
            onClick={onBackToLobby}
            aria-label="Back to lobby"
          >
            <ArrowLeft size={20} />
          </IconButton>
          <div className={styles.compactBrand} data-testid="compact-brand">
            <span className={styles.compactBrandTitle}>
              {inSettings
                ? 'Account Settings'
                : inNotifications
                  ? 'Notifications'
                  : inStats
                    ? 'Statistics'
                    : inPrivacy
                      ? 'Privacy Policy'
                      : inTerms
                        ? 'Terms of Service'
                        : inStudio
                          ? 'Map Studio'
                          : inNewGame
                            ? 'New Game'
                            : inWaitingRoom
                              ? 'Waiting Room'
                              : 'Envoy Profile'}
            </span>
          </div>
        </>
      ) : (
        <div className={styles.compactBrand} data-testid="compact-brand">
          <BrandEmblem
            as="span"
            iconSize={26}
            className={styles.compactBrandEmblem}
          />
          <span className={styles.compactBrandTitle}>Traitorous</span>
        </div>
      )}

      <div className={styles.compactRightActions}>
        {viewMode === 'sandbox' && playtestReturnMapId && onReturnToStudio && (
          <IconButton
            tone="gold"
            data-testid="return-to-studio-btn"
            onClick={onReturnToStudio}
            aria-label="Back to Map Studio"
            title="Back to Map Studio"
          >
            <MapIcon size={15} />
          </IconButton>
        )}
        {onOpenSearch && (
          <IconButton
            className={inGame ? styles.compactNavBtn : undefined}
            data-testid="navbar-search-trigger"
            onClick={onOpenSearch}
            aria-label="Search games and players"
          >
            <Search size={17} />
          </IconButton>
        )}
        {inStudio && studioHeader && (
          <>
            <IconButton
              size="sm"
              emphasis="ghost"
              className={styles.compactNavBtn}
              aria-label="Undo"
              title="Undo"
              disabled={!studioHeader.canUndo || studioHeader.activeStep === 'world-crop'}
              onClick={studioHeader.onUndo}
            >
              <Undo2 size={16} />
            </IconButton>
            <IconButton
              size="sm"
              emphasis="ghost"
              className={styles.compactNavBtn}
              aria-label="Redo"
              title="Redo"
              disabled={!studioHeader.canRedo || studioHeader.activeStep === 'world-crop'}
              onClick={studioHeader.onRedo}
            >
              <Redo2 size={16} />
            </IconButton>
            <StudioSettingsMenu studio={studioHeader} />
          </>
        )}
        {inGame && (
          <GameSettingsMenu
            viewMode={viewMode}
            matchSummary={matchSummary}
            activeGameId={activeGameId}
            myGames={myGames}
            authUser={authUser}
            onSelectGame={onSelectGame}
            playerPower={playerPower}
            onSaveSandbox={onSaveSandbox}
            onResetSandbox={onResetSandbox}
            onDeleteSandbox={onDeleteSandbox}
            onReturnToPreviousGame={onReturnToPreviousGame}
            onSurrenderClick={onSurrenderClick}
            isSurrendered={isSurrendered}
            isGameCreator={isGameCreator}
            onOpenAdminTools={onOpenAdminTools}
            onOpenPlayerManagement={onOpenPlayerManagement}
            adminOverrideActive={adminOverrideActive}
            onToggleAdminOverride={onToggleAdminOverride}
            turnClockOpen={turnClockOpen}
            playerManagementOpen={playerManagementOpen}
            onResolveTurn={onResolveTurn}
            gameOver={gameOver}
            onExitAdmin={onExitAdmin}
          />
        )}
        <AccountDropdownMenu
          authUser={authUser}
          onSignIn={onSignIn}
          onSignOut={onSignOut}
          onOpenAccount={onOpenAccount}
          unreadOnTrigger
          onOpenProfile={onOpenProfile}
          onOpenDisplaySettings={onOpenDisplaySettings}
          onOpenNotificationGame={(gameId) => {
            const target = myGames?.find((g) => g.game_id === gameId);
            if (target && target.game_id !== activeGameId) {
              onSelectGame?.(target);
            }
          }}
        />
      </div>
    </header>
  );
}
