import { type Dispatch, lazy, type SetStateAction, Suspense } from 'react';
import type { AuthModalTab } from '../hooks/useAuthSession';
import type { GameRouteOptions } from '../hooks/useGameRoute';
import {
  isWaitingRoom,
  type WaitingRoomActions,
} from '../hooks/useWaitingRoom';
import type { CopyrightAgent } from '../lib/featureFlags';
import { signOutUser } from '../lib/supabase';
import { DEFAULT_MAP_ID } from '../map/mapPackLoader';
import { MapPackProvider } from '../map/mapPackStore';
import type {
  AuthUser,
  GameState,
  MultiplayerGameSummary,
  Power,
  ProvinceInfo,
  SimulationResult,
} from '../types/diplomacy';
import type { DisplayPrefs } from '../utils/displayPrefs';
import { themePieceFor } from '../utils/themePieces';
import type { ViewMode } from '../utils/viewMode';
import { LoadingScreen } from './AppStatusScreens';
import { GameWorkspaceSkeleton } from './GameWorkspaceSkeleton';
import type { JoinMode, LobbyHomeTab } from './header/LobbyNavTabs';
import { LobbyView } from './LobbyView';
import { type MapOptions, MapOptionsContext } from './map/mapOptions';
import { ThemePieceContext } from './pieces/themePieceContext';
import type { StudioHeaderState } from './studio/studioHeaderTypes';

const AccountSettingsPage = lazy(() =>
  import('./auth/AccountSettingsPage').then((m) => ({
    default: m.AccountSettingsPage,
  })),
);
const DisplaySettingsPage = lazy(() =>
  import('./header/DisplaySettingsPage').then((m) => ({
    default: m.DisplaySettingsPage,
  })),
);

const GameWorkspace = lazy(() =>
  import('./GameWorkspace').then((m) => ({
    default: m.GameWorkspace,
  })),
);

const GlobalStatsView = lazy(() =>
  import('./globalStats/GlobalStatsView').then((m) => ({
    default: m.GlobalStatsView,
  })),
);

const NotificationsPage = lazy(() =>
  import('./notifications/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  })),
);
const PrivacyPolicyPage = lazy(() =>
  import('./legal/PrivacyPolicyPage').then((m) => ({
    default: m.PrivacyPolicyPage,
  })),
);

const TermsOfServicePage = lazy(() =>
  import('./legal/TermsOfServicePage').then((m) => ({
    default: m.TermsOfServicePage,
  })),
);

const UserProfilePage = lazy(() =>
  import('./profile/UserProfilePage').then((m) => ({
    default: m.UserProfilePage,
  })),
);

const NewGamePage = lazy(() =>
  import('./newGame/NewGamePage').then((m) => ({
    default: m.NewGamePage,
  })),
);

const WaitingRoomView = lazy(() =>
  import('./waitingRoom/WaitingRoomView').then((m) => ({
    default: m.WaitingRoomView,
  })),
);

const MapStudioPage = lazy(() =>
  import('./studio/MapStudioPage').then((m) => ({
    default: m.MapStudioPage,
  })),
);

export interface AppContentProps {
  viewMode: ViewMode;
  isCompact: boolean;
  authUser: AuthUser | null;
  setAuthUser: (u: AuthUser | null) => void;
  openAuthPrompt: (reason?: string, tab?: AuthModalTab) => void;
  gamesList: MultiplayerGameSummary[];
  loadingGames: boolean;
  /** Lobby gates (#715): the first auth read is done; the player's own games have loaded. */
  authReady: boolean;
  myGamesLoaded: boolean;
  fetchGamesList: () => Promise<void>;
  boardState: GameState | null;
  shownProvinces: Record<string, ProvinceInfo>;
  activeGameSummary: MultiplayerGameSummary | null;
  activePower: Power;
  lockedPower: Power | null;
  displayPrefs: DisplayPrefs;
  aeroThemeEnabled?: boolean;
  onChangeDisplayPrefs?: (change: Partial<DisplayPrefs>) => void;
  /** The map's options and their saver, for the map and the panel beside its zoom controls. */
  mapOptions: MapOptions;
  onToggleUiSpacing: () => void;
  selectedUnitId: string | null;
  setSelectedUnitId: Dispatch<SetStateAction<string | null>>;
  hoveredUnitId: string | null;
  setHoveredUnitId: Dispatch<SetStateAction<string | null>>;
  highlightedProvinces: string[];
  setHighlightedProvinces: Dispatch<SetStateAction<string[]>>;
  simulationResult: SimulationResult | null;
  layout: any;
  turnHistory: any;
  sandbox: any;
  matchActions: any;
  seats: any;
  waitingRoom: WaitingRoomActions;
  /** The open match's passcode, when this player typed or set it. */
  gamePasscode: string | null;
  spectate: any;
  exits: any;
  directEditActive: boolean;
  directEdit: any;
  adminActions: any;
  searchProfile: any;
  routePasscodeRequest: GameRouteOptions extends never ? never : any;
  clearRoutePasscodeRequest: () => void;
  studioNav: any;
  mapStudioEnabled: boolean;
  onStudioHeaderChange?: (state: StudioHeaderState | null) => void;
  /** The registered DMCA agent the Terms of Service names, or null. */
  copyrightAgent: CopyrightAgent | null;
  triggerToast: (msg: string) => void;
  lobbyTab?: LobbyHomeTab;
  onLobbyTabChange?: (tab: LobbyHomeTab) => void;
  joinMode?: JoinMode;
  onJoinModeChange?: (mode: JoinMode) => void;
}

export function AppContent({
  viewMode,
  isCompact,
  authUser,
  setAuthUser,
  openAuthPrompt,
  gamesList,
  loadingGames,
  authReady,
  myGamesLoaded,
  fetchGamesList,
  boardState,
  shownProvinces,
  activeGameSummary,
  activePower,
  lockedPower,
  displayPrefs,
  aeroThemeEnabled = false,
  onChangeDisplayPrefs,
  mapOptions,
  onToggleUiSpacing,
  selectedUnitId,
  setSelectedUnitId,
  hoveredUnitId,
  setHoveredUnitId,
  highlightedProvinces,
  setHighlightedProvinces,
  simulationResult,
  layout,
  turnHistory,
  sandbox,
  matchActions,
  seats,
  waitingRoom,
  gamePasscode,
  spectate,
  exits,
  directEditActive,
  directEdit,
  adminActions,
  searchProfile,
  routePasscodeRequest,
  clearRoutePasscodeRequest,
  studioNav,
  mapStudioEnabled,
  onStudioHeaderChange,
  copyrightAgent,
  triggerToast,
  lobbyTab,
  onLobbyTabChange,
  joinMode,
  onJoinModeChange,
}: AppContentProps) {
  if (viewMode === 'studio' && mapStudioEnabled) {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <MapOptionsContext.Provider value={mapOptions}>
          <MapStudioPage
            initialMapId={studioNav.studioMapId}
            authUser={authUser}
            isCompact={isCompact}
            displayPrefs={displayPrefs}
            rightSidebarCollapsed={layout.rightSidebarCollapsed}
            setRightSidebarCollapsed={layout.setRightSidebarCollapsed}
            rightSidebarWidth={layout.rightSidebarWidth}
            setRightSidebarWidth={layout.setRightSidebarWidth}
            layoutShifting={layout.layoutShifting}
            onHeaderStateChange={onStudioHeaderChange}
            onOpenAuth={openAuthPrompt}
            onPlaytestMap={studioNav.handlePlaytestStudioMap}
            onHostWithMap={studioNav.handleHostCustomMap}
            onMapIdChange={studioNav.setStudioMapId}
            triggerToast={triggerToast}
          />
        </MapOptionsContext.Provider>
      </Suspense>
    );
  }
  if (viewMode === 'lobby' || viewMode === 'studio') {
    return (
      <LobbyView
        user={authUser}
        authReady={authReady}
        games={gamesList}
        loadingGames={loadingGames}
        myGamesLoaded={myGamesLoaded}
        onRefreshGames={fetchGamesList}
        onNewSandbox={sandbox.handleOpenNewSandboxModal}
        onOpenAuth={openAuthPrompt}
        onAuthSuccess={(u, msg) => {
          setAuthUser(u);
          if (msg) triggerToast(msg);
          void fetchGamesList();
        }}
        onSkipUsernameSetup={() => {
          void signOutUser().finally(() => setAuthUser(null));
        }}
        activeTab={lobbyTab}
        onTabChange={onLobbyTabChange}
        joinMode={joinMode}
        onJoinModeChange={onJoinModeChange}
        onHostGame={() => void searchProfile.openNewGame()}
        onJoinOrEnterGame={seats.handleJoinOrEnterMultiplayerGame}
        onWatchGame={spectate.watchGame}
        passcodeRequest={
          routePasscodeRequest ?? searchProfile.searchPasscodeRequest
        }
        onPasscodeRequestShown={() => {
          clearRoutePasscodeRequest();
          searchProfile.clearSearchPasscodeRequest();
        }}
        onOpenStudio={
          mapStudioEnabled ? () => void studioNav.openStudio(null) : undefined
        }
        onOpenSurrenderModal={seats.handleOpenSurrenderModal}
        uiSpacing={displayPrefs.uiSpacing}
      />
    );
  }
  if (viewMode === 'newGame') {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <NewGamePage
          user={authUser}
          initialMapId={searchProfile.newGameMapId}
          mapStudioEnabled={mapStudioEnabled}
          onBackToLobby={exits.handleBackToLobby}
          onOpenAuth={openAuthPrompt}
          onCreateGame={seats.handleCreateMultiplayerGame}
        />
      </Suspense>
    );
  }
  if (viewMode === 'profile') {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <UserProfilePage
          username={searchProfile.profileUsername}
          authUser={authUser}
          myGames={gamesList}
          refreshKey={searchProfile.profileRefreshKey}
          onBackToLobby={exits.handleBackToLobby}
          onOpenAccount={() => void searchProfile.openSettings()}
          onOpenAuth={(reason) => openAuthPrompt(reason, 'signin')}
          onOpenGame={(gid, opts) => void searchProfile.openGameById(gid, opts)}
          onHostNewGame={searchProfile.handleHostNewGameFromProfile}
        />
      </Suspense>
    );
  }
  if (viewMode === 'stats') {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <GlobalStatsView onBackToLobby={exits.handleBackToLobby} />
      </Suspense>
    );
  }
  if (viewMode === 'privacy') {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <PrivacyPolicyPage onBackToLobby={exits.handleBackToLobby} />
      </Suspense>
    );
  }
  if (viewMode === 'terms') {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <TermsOfServicePage
          onBackToLobby={exits.handleBackToLobby}
          copyrightAgent={copyrightAgent}
        />
      </Suspense>
    );
  }
  if (viewMode === 'notifications') {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <NotificationsPage
          user={authUser}
          onBackToLobby={exits.handleBackToLobby}
          onOpenAuth={(reason) => openAuthPrompt(reason, 'signin')}
          onOpenGame={(gameId) => void searchProfile.openGameById(gameId)}
        />
      </Suspense>
    );
  }
  if (viewMode === 'display') {
    const returnView = searchProfile.displayReturnView as
      | 'sandbox'
      | 'multiplayer'
      | null;
    const returnLabel =
      returnView === 'sandbox'
        ? 'Return to Sandbox'
        : returnView === 'multiplayer'
          ? 'Return to Game'
          : undefined;
    return (
      <Suspense fallback={<LoadingScreen />}>
        <DisplaySettingsPage
          prefs={displayPrefs}
          aeroThemeEnabled={aeroThemeEnabled}
          onChange={(change) => onChangeDisplayPrefs?.(change)}
          returnLabel={returnLabel}
          onReturn={returnView ? searchProfile.returnFromDisplay : undefined}
        />
      </Suspense>
    );
  }
  if (viewMode === 'settings') {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <AccountSettingsPage
          user={authUser}
          displayPrefs={displayPrefs}
          onChangeDisplayPrefs={onChangeDisplayPrefs}
          onBackToLobby={exits.handleBackToLobby}
          onOpenProfile={() => void searchProfile.openProfile(null)}
          onOpenAuth={(reason) => openAuthPrompt(reason, 'signin')}
          onUpdated={(u, msg) => {
            setAuthUser(u);
            if (msg) triggerToast(msg);
            void fetchGamesList();
            searchProfile.bumpProfileRefresh();
          }}
          onSignOut={() => void exits.handleSignOut()}
          onAccountDeleted={() => void exits.handleAccountDeleted()}
        />
      </Suspense>
    );
  }
  if (viewMode === 'multiplayer' && isWaitingRoom(activeGameSummary)) {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <WaitingRoomView
          summary={activeGameSummary}
          timerSettings={
            boardState?.game_id === activeGameSummary.game_id
              ? boardState.timer_settings
              : null
          }
          user={authUser}
          passcode={gamePasscode}
          actions={waitingRoom}
          onClaim={(power) =>
            void seats
              .handleJoinOrEnterMultiplayerGame(
                activeGameSummary.game_id,
                power,
                gamePasscode ?? undefined,
              )
              .catch(() => {})
          }
          onBackToLobby={exits.handleBackToLobby}
        />
      </Suspense>
    );
  }
  const workspaceSkeleton = (
    <GameWorkspaceSkeleton
      leftSidebarCollapsed={layout.leftSidebarCollapsed}
      rightSidebarCollapsed={layout.rightSidebarCollapsed}
      leftSidebarWidth={layout.leftSidebarWidth}
      rightSidebarWidth={layout.rightSidebarWidth}
    />
  );

  if (!boardState) {
    return workspaceSkeleton;
  }

  return (
    <MapPackProvider
      mapId={boardState.map_id ?? DEFAULT_MAP_ID}
      fallback={workspaceSkeleton}
    >
      <Suspense fallback={workspaceSkeleton}>
        <MapOptionsContext.Provider value={mapOptions}>
          <ThemePieceContext.Provider value={themePieceFor(displayPrefs.theme)}>
            <GameWorkspace
              viewMode={viewMode}
              isCompact={isCompact}
              gameState={boardState}
              provinces={shownProvinces}
              activeGameSummary={activeGameSummary}
              playerPower={activePower}
              lockedPower={lockedPower}
              leftSidebarCollapsed={layout.leftSidebarCollapsed}
              setLeftSidebarCollapsed={layout.setLeftSidebarCollapsed}
              rightSidebarCollapsed={layout.rightSidebarCollapsed}
              setRightSidebarCollapsed={layout.setRightSidebarCollapsed}
              leftSidebarWidth={layout.leftSidebarWidth}
              setLeftSidebarWidth={layout.setLeftSidebarWidth}
              rightSidebarWidth={layout.rightSidebarWidth}
              setRightSidebarWidth={layout.setRightSidebarWidth}
              layoutShifting={layout.layoutShifting}
              sheetSnap={layout.sheetSnap}
              setSheetSnap={layout.setSheetSnap}
              toolsDrawerOpen={layout.toolsDrawerOpen}
              closeToolsDrawer={layout.closeToolsDrawer}
              handleDockedBarChange={layout.handleDockedBarChange}
              turnHistory={turnHistory}
              historyTurn={turnHistory.turn}
              viewedEntry={turnHistory.viewedEntry}
              displayPrefs={displayPrefs}
              onToggleUiSpacing={onToggleUiSpacing}
              selectedUnitId={selectedUnitId}
              setSelectedUnitId={setSelectedUnitId}
              hoveredUnitId={hoveredUnitId}
              setHoveredUnitId={setHoveredUnitId}
              highlightedProvinces={highlightedProvinces}
              setHighlightedProvinces={setHighlightedProvinces}
              simulationResult={simulationResult}
              sandboxMode={sandbox.sandboxMode}
              togglingSandbox={sandbox.togglingSandbox}
              sandboxGameId={sandbox.sandboxGameId}
              showSimulationOverlay={sandbox.showSimulationOverlay}
              setShowSimulationOverlay={sandbox.setShowSimulationOverlay}
              matchTimer={sandbox.matchTimer}
              handleToggleSandboxMode={sandbox.handleToggleSandboxMode}
              handleClearForeignPreMoves={sandbox.handleClearForeignPreMoves}
              handleLoadScenario={sandbox.handleLoadScenario}
              handleOpenSaveSandboxModal={sandbox.handleOpenSaveSandboxModal}
              sandboxBranch={{
                onReset: sandbox.handleResetSandbox,
                resetting: sandbox.resettingSandbox,
                onRewind: sandbox.handleRewindSandbox,
                rewinding: sandbox.rewindingSandbox,
              }}
              handleUpdateOrder={
                directEditActive
                  ? directEdit.stageUnitOrder
                  : matchActions.handleUpdateOrder
              }
              handleClearAllOrders={matchActions.handleClearAllOrders}
              handleFinalizeClick={matchActions.handleFinalizeClick}
              handleUnfinalizeClick={matchActions.handleUnfinalizeClick}
              handleAdjudicateTurn={matchActions.handleAdjudicateTurn}
              orderPending={matchActions.orderPending}
              postTimerAction={matchActions.postTimerAction}
              handleTimerExpired={matchActions.handleTimerExpired}
              handleSelectPower={spectate.handleSelectPower}
              spectator={spectate.spectator}
              directEditActive={directEditActive}
              directEdit={directEdit}
              turnClockSettings={adminActions.turnClockSettings}
              playerManagementSettings={adminActions.playerManagementSettings}
              onOpenAdminTools={adminActions.openAdminTools}
            />
          </ThemePieceContext.Provider>
        </MapOptionsContext.Provider>
      </Suspense>
    </MapPackProvider>
  );
}
