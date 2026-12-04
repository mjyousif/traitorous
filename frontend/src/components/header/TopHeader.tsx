import { Crown, Map as MapIcon, Search } from 'lucide-react';
import type { DisplayPrefsSaveState } from '../../hooks/useDisplayPrefs';
import { getPowerMeta } from '../../map/mapPackStore';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
  TurnHistoryEntry,
} from '../../types/diplomacy';
import type { DisplayPrefs } from '../../utils/displayPrefs';
import { isBoardView, type ViewMode } from '../../utils/viewMode';
import { BrandEmblem } from '../ui/BrandEmblem';
import { Button } from '../ui/Button';
import { AccountDropdownMenu } from './AccountDropdownMenu';
import { GameSettingsMenu } from './GameSettingsMenu';
import styles from './TopHeader.module.css';
import { TurnChronicle } from './TurnChronicle';

export interface TopHeaderProps {
  viewMode: ViewMode;
  /** The turn on the board. Shown only away from the lobby. */
  turn: { season: string; year: number; phase: string };
  winner: Power | null;
  onBackToLobby: () => void;
  onEnterSoloSandbox: (event?: React.MouseEvent) => void;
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
  onSwitchToSoloSandbox?: () => void;
  onSelectGame?: (game: MultiplayerGameSummary) => void;
  playerPower: Power;
  displayPrefs: DisplayPrefs;
  displayPrefsSaveState: DisplayPrefsSaveState;
  onChangeDisplayPrefs: (change: Partial<DisplayPrefs>) => void;
  isGameCreator?: boolean;
  onOpenAdminTools?: () => void;
  adminOverrideActive?: boolean;
  onToggleAdminOverride?: () => void;
  turnClockOpen?: boolean;
  onResolveTurn?: (event?: React.MouseEvent) => void;
  onExitAdmin?: () => void;
  authUser: AuthUser | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenAccount?: () => void;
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
  playtestReturnMapId?: string | null;
  onReturnToStudio?: () => void;
}

/**
 * The desktop top bar: brand and navigation on the left, the turn (and the winner, once
 * there is one) in the middle while a board is open, and the unified account/settings
 * dropdown on the right. Phones get `CompactTopBar` instead.
 */
export function TopHeader({
  viewMode,
  turn,
  winner,
  onBackToLobby,
  onEnterSoloSandbox,
  onSaveSandbox,
  onResetSandbox,
  onDeleteSandbox,
  onReturnToPreviousGame,
  onSurrenderClick,
  isSurrendered = false,
  matchSummary,
  activeGameId,
  myGames,
  onSwitchToSoloSandbox,
  onSelectGame,
  playerPower,
  displayPrefs,
  displayPrefsSaveState,
  onChangeDisplayPrefs,
  isGameCreator = false,
  onOpenAdminTools,
  adminOverrideActive = false,
  onToggleAdminOverride,
  turnClockOpen = false,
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
  playtestReturnMapId,
  onReturnToStudio,
}: TopHeaderProps) {
  const inGame = isBoardView(viewMode);
  const isMac =
    typeof navigator !== 'undefined' &&
    /mac/i.test(navigator.platform || navigator.userAgent);

  return (
    <header className={styles.imperialTopHeader}>
      <div className={styles.brandAndNav}>
        <div
          className={styles.brandBlock}
          data-clickable="true"
          data-testid="brand-block"
          onClick={onBackToLobby}
          title="Return to Main Lobby"
        >
          <BrandEmblem />
          <h1 className={styles.brandTitle}>TRAITOROUS 1901</h1>
        </div>
      </div>

      {/* Center Board Readout (Only when viewing Map Board) */}
      {inGame && (
        <div className={styles.headerCenterTelemetry}>
          <TurnChronicle
            turn={turn}
            entries={historyEntries}
            viewIndex={historyViewIndex}
            locked={historyLocked}
            onSelect={onSelectHistoryTurn}
            onStep={onStepHistoryTurn}
          />

          {winner && (
            <div className={styles.headerCenterBadges}>
              <button
                type="button"
                className={styles.gameOverPill}
                data-testid="game-over-pill"
                onClick={onOpenGameOverModal}
                title="View Campaign Conclusion Summary"
              >
                <Crown size={14} />
                <span>{getPowerMeta(winner).shortName.toUpperCase()} WINS</span>
              </button>
            </div>
          )}
        </div>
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
            data-compact-bar={String(inGame)}
            onClick={onOpenSearch}
            aria-label="Search games and players"
            title="Search games and players (Ctrl+K / Cmd+K)"
          >
            <Search size={14} aria-hidden="true" />
            <span className={styles.searchTriggerLabel}>Search…</span>
            <kbd className={styles.searchShortcut}>
              {isMac ? '⌘K' : 'Ctrl K'}
            </kbd>
          </button>
        )}
        {inGame && (
          <GameSettingsMenu
            viewMode={viewMode}
            matchSummary={matchSummary}
            playerPower={playerPower}
            onEnterSoloSandbox={onEnterSoloSandbox}
            onSaveSandbox={onSaveSandbox}
            onResetSandbox={onResetSandbox}
            onDeleteSandbox={onDeleteSandbox}
            onReturnToPreviousGame={onReturnToPreviousGame}
            onSurrenderClick={onSurrenderClick}
            isSurrendered={isSurrendered}
            isGameCreator={isGameCreator}
            onOpenAdminTools={onOpenAdminTools}
            adminOverrideActive={adminOverrideActive}
            onToggleAdminOverride={onToggleAdminOverride}
            turnClockOpen={turnClockOpen}
            onResolveTurn={onResolveTurn}
            gameOver={Boolean(winner)}
            onExitAdmin={onExitAdmin}
          />
        )}
        <AccountDropdownMenu
          viewMode={viewMode}
          activeGameId={activeGameId}
          activeGameSummary={matchSummary}
          myGames={myGames}
          authUser={authUser}
          onSignIn={onSignIn}
          onSignOut={onSignOut}
          onOpenAccount={onOpenAccount}
          onOpenProfile={onOpenProfile}
          displayPrefs={displayPrefs}
          displayPrefsSaveState={displayPrefsSaveState}
          onChangeDisplayPrefs={onChangeDisplayPrefs}
          onSwitchToSoloSandbox={onSwitchToSoloSandbox}
          onSelectGame={onSelectGame}
          onOpenStudio={onOpenStudio}
        />
      </div>
    </header>
  );
}
