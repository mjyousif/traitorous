import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { AuthModalTab } from '../hooks/useAuthSession';
import { isWaitingRoom } from '../hooks/useWaitingRoom';
import type {
  AuthUser,
  GameState,
  MultiplayerGameSummary,
  Power,
  TurnHistoryEntry,
} from '../types/diplomacy';
import { drawPowersOf } from '../utils/gameOver';
import { filterAndSortMyGames } from '../utils/heroGame';
import { isBoardView, type ViewMode } from '../utils/viewMode';
import { CompactTopBar } from './header/CompactTopBar';
import { LobbyNavTabs, type TopNavTab } from './header/LobbyNavTabs';
import navTabStyles from './header/LobbyNavTabs.module.css';
import type { TopBarTurnClockProps } from './header/TopBarTurnClock';
import { TopHeader, type TopHeaderProps } from './header/TopHeader';
import type { StudioHeaderState } from './studio/studioHeaderTypes';
import { Toast } from './ui/Toast';

export interface AppHeaderProps {
  viewMode: ViewMode;
  isCompact: boolean;
  gameState: GameState | null;
  activeGameId: string;
  activeGameSummary: MultiplayerGameSummary | null;
  games?: MultiplayerGameSummary[];
  playerPower: Power;
  lockedPower?: Power | null;
  onOpenDisplaySettings?: () => void;
  authUser: AuthUser | null;
  openAuthPrompt: (reason?: string, tab?: AuthModalTab) => void;
  onOpenAccount?: () => void;
  onOpenNotifications?: () => void;
  onOpenStats?: () => void;
  handleSignOut: () => void;
  handleBackToLobby: () => void;
  onSaveSandbox?: () => void;
  onResetSandbox?: (event?: React.MouseEvent) => void;
  onDeleteSandbox?: (event?: React.MouseEvent) => void;
  onReturnToPreviousGame?: () => void;
  onSelectGame?: (game: MultiplayerGameSummary) => void;
  onOpenSurrenderModal?: (game: MultiplayerGameSummary, power: Power) => void;
  /** The phone's tools drawer, opened from ≡. */
  toolsDrawerOpen: boolean;
  setToolsDrawerOpen: Dispatch<SetStateAction<boolean>>;
  toolsToggleRef: RefObject<HTMLButtonElement | null>;
  /** The host's Direct-Edit, on and in this game, which shows a banner. */
  isGameCreator?: boolean;
  directEditActive: boolean;
  openAdminTools: () => void;
  openPlayerManagement?: () => void;
  onToggleDirectEdit: () => void;
  turnClockOpen?: boolean;
  playerManagementOpen?: boolean;
  onResolveTurn?: (event?: React.MouseEvent) => void;
  onExitAdmin?: () => void;
  toastBanner: string | null;
  /** Clears the toast at once, from a tap, click, Enter or Space on it. */
  onDismissToast: () => void;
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
  turnClock?: TopBarTurnClockProps;
  sandboxMode?: boolean;
  topNavTab?: TopNavTab | null;
  onSelectTopNavTab?: (tab: TopNavTab) => void;
}

/**
 * Everything above the board: the top bar (a unified bar sharing `TurnChronicle`,
 * `GameSettingsMenu`, and `AccountDropdownMenu` across desktop and phone), and the toast.
 */
export function AppHeader({
  viewMode,
  isCompact,
  gameState,
  activeGameId,
  activeGameSummary,
  games = [],
  playerPower,
  lockedPower = null,
  onOpenDisplaySettings,
  authUser,
  openAuthPrompt,
  onOpenAccount,
  onOpenNotifications,
  onOpenStats,
  handleSignOut,
  handleBackToLobby,
  onSaveSandbox,
  onResetSandbox,
  onDeleteSandbox,
  onReturnToPreviousGame,
  onSelectGame,
  onOpenSurrenderModal,
  toolsDrawerOpen,
  setToolsDrawerOpen,
  toolsToggleRef,
  isGameCreator = false,
  directEditActive,
  openAdminTools,
  openPlayerManagement,
  onToggleDirectEdit,
  turnClockOpen = false,
  playerManagementOpen = false,
  onResolveTurn,
  onExitAdmin,
  toastBanner,
  onDismissToast,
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
  onSelectTopNavTab,
}: AppHeaderProps) {
  const myGames = filterAndSortMyGames(games, authUser);
  const sandboxCount = myGames.filter((g) => g.is_sandbox).length;
  const showCompactNavStrip =
    isCompact &&
    !isBoardView(viewMode) &&
    viewMode !== 'studio' &&
    Boolean(onSelectTopNavTab);
  const isLockedPowerSurrendered = Boolean(
    lockedPower && gameState?.surrendered_powers?.includes(lockedPower),
  );
  const handleSurrenderClick =
    viewMode === 'multiplayer' &&
    activeGameSummary &&
    lockedPower &&
    onOpenSurrenderModal &&
    !isLockedPowerSurrendered
      ? () => onOpenSurrenderModal(activeGameSummary, lockedPower)
      : undefined;

  const headerProps: TopHeaderProps = {
    viewMode,
    inWaitingRoom: isWaitingRoom(activeGameSummary),
    turn: gameState,
    winner: gameState?.winner ?? null,
    drawPowers: gameState ? drawPowersOf(gameState) : [],
    onBackToLobby: handleBackToLobby,
    onSaveSandbox,
    onResetSandbox,
    onDeleteSandbox,
    onReturnToPreviousGame,
    onSurrenderClick: handleSurrenderClick,
    isSurrendered: isLockedPowerSurrendered,
    matchSummary: activeGameSummary,
    activeGameId,
    myGames,
    onSelectGame,
    playerPower: lockedPower ?? playerPower,
    onOpenDisplaySettings,
    isGameCreator,
    onOpenAdminTools: openAdminTools,
    onOpenPlayerManagement: openPlayerManagement,
    adminOverrideActive: directEditActive,
    onToggleAdminOverride: onToggleDirectEdit,
    turnClockOpen,
    playerManagementOpen,
    onResolveTurn,
    onExitAdmin,
    authUser,
    onSignIn: () => openAuthPrompt(undefined, 'signin'),
    onSignOut: handleSignOut,
    onOpenAccount,
    onOpenNotifications,
    onOpenStats,
    historyEntries,
    historyViewIndex,
    historyLocked,
    onSelectHistoryTurn,
    onStepHistoryTurn,
    onOpenGameOverModal,
    onOpenSearch,
    onOpenProfile,
    onOpenStudio,
    studioHeader,
    playtestReturnMapId,
    onReturnToStudio,
    turnClock,
    sandboxMode,
    topNavTab,
    sandboxCount,
    onSelectTopNavTab,
  };

  // The signed-out landing page carries its own brand, so it shows no top bar.
  const hideTopBar =
    viewMode === 'lobby' && (!authUser || Boolean(authUser.needsUsernameSetup));

  return (
    <>
      {hideTopBar ? null : isCompact ? (
        <>
          <CompactTopBar
            {...headerProps}
            toolsOpen={toolsDrawerOpen}
            onToggleTools={() => setToolsDrawerOpen((open) => !open)}
            toolsToggleRef={toolsToggleRef}
          />
          {showCompactNavStrip && onSelectTopNavTab && (
            <div
              className={navTabStyles.compactStrip}
              data-testid="compact-nav-strip"
            >
              <LobbyNavTabs
                activeTab={topNavTab}
                sandboxCount={sandboxCount}
                showStudio={Boolean(onOpenStudio)}
                onSelectTab={onSelectTopNavTab}
              />
            </div>
          )}
        </>
      ) : (
        <TopHeader {...headerProps} />
      )}

      {/* Under the top bar, or at the bottom where there is none, clear of the page's title. */}
      {toastBanner && (
        <Toast
          message={toastBanner}
          anchor={hideTopBar ? 'bottom' : 'top-bar'}
          onDismiss={onDismissToast}
        />
      )}
    </>
  );
}
