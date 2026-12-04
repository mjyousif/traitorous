import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { AuthModalTab } from '../hooks/useAuthSession';
import type { GameRouteOptions } from '../hooks/useGameRoute';
import type {
  AuthUser,
  GameState,
  MultiplayerGameSummary,
  Power,
  ProvinceInfo,
  SimulationResult,
} from '../types/diplomacy';
import type { DisplayPrefs } from '../utils/displayPrefs';
import type { ViewMode } from '../utils/viewMode';
import { AccountSettingsPage } from './auth/AccountSettingsPage';
import type { GameMapHandle } from './GameMap';
import { GameWorkspace } from './GameWorkspace';
import { LobbyView } from './LobbyView';
import { UserProfilePage } from './profile/UserProfilePage';
import { MapStudioPage } from './studio/MapStudioPage';

export interface AppContentProps {
  viewMode: ViewMode;
  isCompact: boolean;
  authUser: AuthUser | null;
  setAuthUser: (u: AuthUser | null) => void;
  openAuthPrompt: (reason?: string, tab?: AuthModalTab) => void;
  gamesList: MultiplayerGameSummary[];
  loadingGames: boolean;
  fetchGamesList: () => Promise<void>;
  boardState: GameState;
  shownProvinces: Record<string, ProvinceInfo>;
  activeGameSummary: MultiplayerGameSummary | null;
  activePower: Power;
  lockedPower: Power | null;
  displayPrefs: DisplayPrefs;
  onToggleUiSpacing: () => void;
  mapRef: RefObject<GameMapHandle | null>;
  zoomPercent: number;
  setZoomPercent: Dispatch<SetStateAction<number>>;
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
  spectate: any;
  exits: any;
  directEditActive: boolean;
  directEdit: any;
  isGameCreator: boolean;
  adminActions: any;
  searchProfile: any;
  routePasscodeRequest: GameRouteOptions extends never ? never : any;
  clearRoutePasscodeRequest: () => void;
  studioNav: any;
  triggerToast: (msg: string) => void;
}

export function AppContent({
  viewMode,
  isCompact,
  authUser,
  setAuthUser,
  openAuthPrompt,
  gamesList,
  loadingGames,
  fetchGamesList,
  boardState,
  shownProvinces,
  activeGameSummary,
  activePower,
  lockedPower,
  displayPrefs,
  onToggleUiSpacing,
  mapRef,
  zoomPercent,
  setZoomPercent,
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
  spectate,
  exits,
  directEditActive,
  directEdit,
  isGameCreator,
  adminActions,
  searchProfile,
  routePasscodeRequest,
  clearRoutePasscodeRequest,
  studioNav,
  triggerToast,
}: AppContentProps) {
  if (viewMode === 'lobby') {
    return (
      <LobbyView
        user={authUser}
        games={gamesList}
        loadingGames={loadingGames}
        onRefreshGames={fetchGamesList}
        onEnterSandbox={exits.guardedEnterSoloSandbox}
        onOpenAuth={openAuthPrompt}
        onCreateGame={seats.handleCreateMultiplayerGame}
        onJoinOrEnterGame={seats.handleJoinOrEnterMultiplayerGame}
        onWatchGame={spectate.watchGame}
        passcodeRequest={
          routePasscodeRequest ?? searchProfile.searchPasscodeRequest
        }
        onPasscodeRequestShown={() => {
          clearRoutePasscodeRequest();
          searchProfile.clearSearchPasscodeRequest();
        }}
        openHostRequested={searchProfile.pendingHostDialog}
        onHostRequestShown={searchProfile.clearPendingHostDialog}
        onOpenStudio={() => void studioNav.openStudio(null)}
        pendingHostMapId={studioNav.pendingHostMapId}
        onHostMapRequestShown={studioNav.clearPendingHostMapId}
        onOpenSurrenderModal={seats.handleOpenSurrenderModal}
      />
    );
  }
  if (viewMode === 'profile') {
    return (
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
    );
  }
  if (viewMode === 'settings') {
    return (
      <AccountSettingsPage
        user={authUser}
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
      />
    );
  }
  if (viewMode === 'studio') {
    return (
      <MapStudioPage
        initialMapId={studioNav.studioMapId}
        authUser={authUser}
        onOpenAuth={openAuthPrompt}
        onPlaytestMap={studioNav.handlePlaytestStudioMap}
        onHostWithMap={studioNav.handleHostCustomMap}
        triggerToast={triggerToast}
      />
    );
  }
  return (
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
      sheetSnap={layout.sheetSnap}
      setSheetSnap={layout.setSheetSnap}
      toolsDrawerOpen={layout.toolsDrawerOpen}
      closeToolsDrawer={layout.closeToolsDrawer}
      handleDockedBarChange={layout.handleDockedBarChange}
      turnHistory={turnHistory}
      historyTurn={turnHistory.turn}
      viewedEntry={turnHistory.viewedEntry}
      mapRef={mapRef}
      zoomPercent={zoomPercent}
      setZoomPercent={setZoomPercent}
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
      sandboxGameId={sandbox.sandboxGameId}
      showSimulationOverlay={sandbox.showSimulationOverlay}
      setShowSimulationOverlay={sandbox.setShowSimulationOverlay}
      matchTimer={sandbox.matchTimer}
      handleToggleSandboxMode={sandbox.handleToggleSandboxMode}
      handleClearForeignPreMoves={sandbox.handleClearForeignPreMoves}
      handleLoadScenario={sandbox.handleLoadScenario}
      handleOpenSaveSandboxModal={sandbox.handleOpenSaveSandboxModal}
      handleUpdateOrder={
        directEditActive
          ? directEdit.stageUnitOrder
          : matchActions.handleUpdateOrder
      }
      handleClearAllOrders={matchActions.handleClearAllOrders}
      handleFinalizeClick={matchActions.handleFinalizeClick}
      handleUnfinalizeClick={matchActions.handleUnfinalizeClick}
      handleAdjudicateTurn={matchActions.handleAdjudicateTurn}
      postTimerAction={matchActions.postTimerAction}
      handleTimerExpired={matchActions.handleTimerExpired}
      handleSelectPower={spectate.handleSelectPower}
      spectator={spectate.spectator}
      isGameCreator={isGameCreator}
      directEditActive={directEditActive}
      directEdit={directEdit}
      turnClockSettings={adminActions.turnClockSettings}
    />
  );
}
