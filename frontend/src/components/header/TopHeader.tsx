import { BarChart3, Map as MapIcon, Redo2, Search, Undo2 } from 'lucide-react';
import { getPowerMeta } from '../../map/mapPackStore';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
  TurnHistoryEntry,
} from '../../types/diplomacy';
import { isBoardView, type ViewMode } from '../../utils/viewMode';
import type { StudioHeaderState } from '../studio/studioHeaderTypes';
import { BrandEmblem } from '../ui/BrandEmblem';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { AccountDropdownMenu } from './AccountDropdownMenu';
import { GameSettingsMenu } from './GameSettingsMenu';
import { LobbyNavTabs, type TopNavTab } from './LobbyNavTabs';
import { StudioSettingsMenu } from './StudioSettingsMenu';
import { StudioStepDropdown } from './StudioStepDropdown';
import { TopBarTurnClock, type TopBarTurnClockProps } from './TopBarTurnClock';
import styles from './TopHeader.module.css';
import { TurnChronicle } from './TurnChronicle';

export interface TopHeaderProps {
  viewMode: ViewMode;
  /** The open match is in its waiting room: no board, so no turn, clock or game menu. */
  inWaitingRoom?: boolean;
  /** The turn on the board. Shown only away from the lobby. */
  turn: { season: string; year: number; phase: string } | null;
  winner: Power | null;
  /** The powers sharing an agreed draw; empty unless the game ended in one. */
  drawPowers?: Power[];
  onBackToLobby: () => void;
  onSaveSandbox?: () => void;
  onResetSandbox?: (event?: React.MouseEvent) => void;
  onDeleteSandbox?: (event?: React.MouseEvent) => void;
  onReturnToPreviousGame?: () => void;
  onSurrenderClick?: () => void;
  isSurrendered?: boolean;
  /** The match being played, named with the player's power in multiplayer. */
  matchSummary: MultiplayerGameSummary | null;
  activeGameId?: string;
  myGames?: MultiplayerGameSummary[];
  onSelectGame?: (game: MultiplayerGameSummary) => void;
  playerPower: Power;
  onOpenDisplaySettings?: () => void;
  isGameCreator?: boolean;
  onOpenAdminTools?: () => void;
  onOpenPlayerManagement?: () => void;
  adminOverrideActive?: boolean;
  onToggleAdminOverride?: () => void;
  turnClockOpen?: boolean;
  playerManagementOpen?: boolean;
  onResolveTurn?: (event?: React.MouseEvent) => void;
  onExitAdmin?: () => void;
  authUser: AuthUser | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenAccount?: () => void;
  /** Opens the notifications page; the bell shows only for a signed-in player. */
  onOpenNotifications?: () => void;
  /** Opens the public Statistics page. */
  onOpenStats?: () => void;
  /** Turn history controls unified with the top-bar turn chronicle. */
  historyEntries?: TurnHistoryEntry[];
  historyViewIndex?: number | null;
  historyLocked?: boolean;
  onSelectHistoryTurn?: (index: number | null) => void;
  onStepHistoryTurn?: (delta: -1 | 1) => void;
  onOpenGameOverModal?: () => void;
  onOpenSearch?: () => void;
  onOpenProfile?: () => void;
  onOpenStudio?: () => void;
  studioHeader?: StudioHeaderState | null;
  playtestReturnMapId?: string | null;
  onReturnToStudio?: () => void;
  /** Live turn clock shown beside the season/year readout while on a board. */
  turnClock?: TopBarTurnClockProps;
  sandboxMode?: boolean;
  topNavTab?: TopNavTab | null;
  sandboxCount?: number;
  onSelectTopNavTab?: (tab: TopNavTab) => void;
}

/**
 * The desktop top bar: brand and navigation on the left, the turn (and the winner, once
 * there is one) in the middle while a board is open, and the unified account/settings
 * dropdown on the right. Phones get `CompactTopBar` instead.
 */
export function TopHeader({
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
  onOpenStudio,
  studioHeader = null,
  playtestReturnMapId,
  onReturnToStudio,
  turnClock,
  sandboxMode = false,
  topNavTab = null,
  sandboxCount = 0,
  onSelectTopNavTab,
}: TopHeaderProps) {
  const inGame = isBoardView(viewMode) && !inWaitingRoom;
  const inStudio = viewMode === 'studio' && Boolean(studioHeader);
  const gameOver = Boolean(winner) || drawPowers.length > 0;

  return (
    <header className={styles.imperialTopHeader}>
      <div className={styles.brandAndNav}>
        <a
          href="/"
          className={styles.brandBlock}
          data-testid="brand-block"
          onClick={(event) => {
            // Ctrl, Cmd or Shift + click opens the lobby in a new tab or window, as on any link.
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            onBackToLobby();
          }}
          title="Return to Main Lobby"
        >
          <BrandEmblem />
          <h1 className={styles.brandTitle}>TRAITOROUS</h1>
        </a>
      </div>

      {/* Center Board Readout (in-game) or Top Navigation Tabs (outside game) */}
      {inGame ? (
        <div className={styles.headerCenterTelemetry}>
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
            <div className={styles.headerCenterBadges}>
              <button
                type="button"
                className={styles.gameOverPill}
                data-testid="game-over-pill"
                data-result={winner ? 'solo' : 'draw'}
                onClick={onOpenGameOverModal}
                title={
                  winner
                    ? `${getPowerMeta(winner).shortName} wins — View Match Summary`
                    : `Draw: ${drawPowers.map((p) => getPowerMeta(p).shortName).join(', ')} — View Match Summary`
                }
              >
                <BarChart3 size={13} aria-hidden="true" />
                <span>Match Summary</span>
              </button>
            </div>
          )}
        </div>
      ) : inStudio && studioHeader ? (
        <div className={styles.headerCenterTelemetry}>
          <StudioStepDropdown studio={studioHeader} />
        </div>
      ) : (
        onSelectTopNavTab && (
          <div className={styles.headerCenterTelemetry}>
            <LobbyNavTabs
              activeTab={topNavTab}
              profileLabel={authUser?.displayName ?? null}
              sandboxCount={sandboxCount}
              showStudio={Boolean(onOpenStudio)}
              onSelectTab={onSelectTopNavTab}
              onOpenAccount={onOpenAccount}
              onOpenDisplaySettings={onOpenDisplaySettings}
            />
          </div>
        )
      )}

      {/* Right Header Controls: Search, Game Settings & Account Menu */}
      <div className={styles.headerRightActions}>
        {viewMode === 'sandbox' && playtestReturnMapId && onReturnToStudio && (
          <Button
            size="sm"
            variant="secondary"
            data-testid="return-to-studio-btn"
            onClick={onReturnToStudio}
          >
            <MapIcon size={14} />
            <span>Back to Studio</span>
          </Button>
        )}
        {onOpenSearch && (
          <button
            type="button"
            data-testid="navbar-search-trigger"
            className={styles.searchTrigger}
            onClick={onOpenSearch}
            aria-label="Search games and players"
            title="Search games and players"
          >
            <Search size={14} aria-hidden="true" />
            <span className={styles.searchTriggerLabel}>Search…</span>
          </button>
        )}
        {inStudio && studioHeader && (
          <>
            <IconButton
              size="sm"
              emphasis="ghost"
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              disabled={!studioHeader.canUndo || studioHeader.activeStep === 'world-crop'}
              onClick={studioHeader.onUndo}
            >
              <Undo2 size={15} />
            </IconButton>
            <IconButton
              size="sm"
              emphasis="ghost"
              aria-label="Redo"
              title="Redo (Ctrl+Y)"
              disabled={!studioHeader.canRedo || studioHeader.activeStep === 'world-crop'}
              onClick={studioHeader.onRedo}
            >
              <Redo2 size={15} />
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
