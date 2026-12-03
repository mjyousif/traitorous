import { useRef, useState } from 'react';
import styles from './App.module.css';
import { AppHeader } from './components/AppHeader';
import { AppModals } from './components/AppModals';
import { ErrorScreen, LoadingScreen } from './components/AppStatusScreens';
import { AccountSettingsPage } from './components/auth/AccountSettingsPage';
import type { GameMapHandle } from './components/GameMap';
import { GameWorkspace } from './components/GameWorkspace';
import { LobbyView } from './components/LobbyView';
import { useConfirm } from './components/modal/ConfirmModal';
import { UserProfilePage } from './components/profile/UserProfilePage';
import { withTerritoryNames } from './data/provinceAbbreviations';
import { useActiveMapSync } from './hooks/useActiveMapSync';
import { useAdminActions } from './hooks/useAdminActions';
import { useAdminMode } from './hooks/useAdminMode';
import { useAppSync } from './hooks/useAppSync';
import { useAuthSession } from './hooks/useAuthSession';
import { useBoardExits } from './hooks/useBoardExits';
import { useCompactLayout } from './hooks/useCompactLayout';
import { useDisplayPrefs } from './hooks/useDisplayPrefs';
import { useGameRoute } from './hooks/useGameRoute';
import { useGameSession } from './hooks/useGameSession';
import { useMatchActions } from './hooks/useMatchActions';
import { useSandboxSession } from './hooks/useSandboxSession';
import { useSearchAndProfile } from './hooks/useSearchAndProfile';
import { useSeatActions } from './hooks/useSeatActions';
import { useSpectate } from './hooks/useSpectate';
import { useToast } from './hooks/useToast';
import { useTurnHistory } from './hooks/useTurnHistory';
import { useWorkspaceLayout } from './hooks/useWorkspaceLayout';
import type { SimulationResult } from './types/diplomacy';
import { resolvePlayerPower } from './utils/adminHelpers';
import { toggledUiSpacing } from './utils/displayPrefs';
import { initialViewMode } from './utils/gameRoute';
import { DEFAULT_CAMERA } from './utils/mapCameraHelpers';
import { turnLabel } from './utils/timerHelpers';
import { isBoardView, type ViewMode } from './utils/viewMode';

export function App() {
  const [viewMode, setViewMode] = useState<ViewMode>(initialViewMode);
  const [simulationResult, setSimulationResult] =
    useState<SimulationResult | null>(null);
  const session = useGameSession({ viewMode, setSimulationResult });
  useActiveMapSync(viewMode, session.gameState?.map_id);
  const {
    activeGameId,
    activeGameSummary,
    lockedPower,
    matchPasscodes,
    playerPower,
    gamesList,
    loadingGames,
    gameState,
    provinces,
    loading,
    errorMsg,
    applyServerState,
    fetchGamesList,
  } = session;
  const auth = useAuthSession();
  const { authUser, authReady, setAuthUser, openAuthPrompt } = auth;
  const {
    prefs: displayPrefs,
    saveState: displayPrefsSaveState,
    updatePrefs: updateDisplayPrefs,
  } = useDisplayPrefs(authUser);
  // Names as this player wants them shown (full or abbreviated). Game logic keeps `provinces`.
  const shownProvinces = withTerritoryNames(
    provinces,
    displayPrefs.territoryNames,
  );
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [hoveredUnitId, setHoveredUnitId] = useState<string | null>(null);
  const [highlightedProvinces, setHighlightedProvinces] = useState<string[]>(
    [],
  );
  const [zoomPercent, setZoomPercent] = useState<number>(() =>
    Math.round(DEFAULT_CAMERA.zoom * 100),
  );
  const isCompact = useCompactLayout();
  const layout = useWorkspaceLayout({ viewMode, activeGameId, isCompact });
  const mapRef = useRef<GameMapHandle | null>(null);
  const { toastBanner, triggerToast } = useToast();
  const { confirm, confirmModal } = useConfirm();
  const turnHistory = useTurnHistory({
    gameId: activeGameId,
    liveTurnKey: gameState ? turnLabel(gameState) : '',
    passcode: matchPasscodes[activeGameId] ?? null,
    enabled: isBoardView(viewMode),
  });
  const admin = useAdminMode({
    viewMode,
    activeGameId,
    activeGameSummary,
    lockedPower,
    gameState,
    provinces,
    authUser,
    applyServerState,
    fetchGamesList,
    triggerToast,
    confirm,
  });
  const { isGameCreator, directEditActive, directEdit } = admin;
  const closeAdminTools = () => {
    admin.setAdminModalOpen(false);
    admin.setAdminOverrideActive(false);
  };
  // Hypothetical Mode, the scenario reset and saving a sandbox.
  const sandbox = useSandboxSession({
    activeGameId,
    setActiveGameId: session.setActiveGameId,
    setActiveGameSummary: session.setActiveGameSummary,
    gameState,
    playerPower,
    authUser,
    openAuthPrompt,
    triggerToast,
    goLive: turnHistory.goLive,
    setLoading: session.setLoading,
    setSelectedUnitId,
    applyServerState,
    fetchGame: session.fetchGame,
    fetchGamesList,
  });

  // In multiplayer Hypothetical Mode, Standings and unit selection can switch the commanded power on the ephemeral branch.
  const activePower = resolvePlayerPower(
    viewMode,
    lockedPower,
    gameState?.active_power,
    sandbox.sandboxMode,
    session.spectatorPower,
  );

  // The live socket, the first load, the fallback poll, turn alerts and sandbox exit.
  const { handleTimerExpired, gameOver } = useAppSync({
    viewMode,
    session,
    sandbox,
    authUser,
    soundEnabled: displayPrefs.soundNotifications,
    triggerToast,
    setSelectedUnitId,
    setSimulationResult,
  });

  // Orders, finalizing, resolving the turn and the turn clock.
  const matchActions = useMatchActions({
    viewMode,
    activeGameId,
    lockedPower,
    gameState,
    playerPower: activePower,
    directEditActive,
    sandboxMode: sandbox.sandboxMode,
    sandboxGameId: sandbox.sandboxGameId,
    draftGameId: sandbox.draftGameId,
    requireRealBoard: sandbox.requireRealBoard,
    setHypotheticalMatchTimer: sandbox.setHypotheticalMatchTimer,
    triggerToast,
    setSelectedUnitId,
    applyServerState,
    beginOptimisticOrder: session.beginOptimisticOrder,
    settleOptimisticOrder: session.settleOptimisticOrder,
    clearPendingOrders: session.clearPendingOrders,
    fetchGamesList,
  });

  const seats = useSeatActions({
    viewMode,
    setViewMode,
    activeGameId,
    setActiveGameId: session.setActiveGameId,
    activeGameSummary,
    setActiveGameSummary: session.setActiveGameSummary,
    lockedPower,
    setLockedPower: session.setLockedPower,
    setProvinces: session.setProvinces,
    setLoading: session.setLoading,
    boardRequestSeq: session.boardRequestSeq,
    applyServerState,
    fetchGamesList,
    authUser,
    openAuthPrompt,
    sandboxMode: sandbox.sandboxMode,
    sandboxGameId: sandbox.sandboxGameId,
    draftGameId: sandbox.draftGameId,
    setSandboxGameId: sandbox.setSandboxGameId,
    setSandboxMode: sandbox.setSandboxMode,
    setShowSimulationOverlay: sandbox.setShowSimulationOverlay,
    requireRealBoard: sandbox.requireRealBoard,
    matchPasscodes,
    setMatchPasscodes: session.setMatchPasscodes,
    confirm,
    triggerToast,
    setSelectedUnitId,
  });
  const spectate = useSpectate({
    session,
    seats,
    setViewMode,
    authUser,
    triggerToast,
  });
  const exits = useBoardExits({
    setViewMode,
    authUser,
    viewMode,
    seats,
    triggerToast,
    confirmIfDirty: directEdit.confirmIfDirty,
    confirm,
    closeAdminTools,
    goLive: turnHistory.goLive,
    handleLoadScenario: sandbox.handleLoadScenario,
    fetchGamesList,
  });
  const searchProfile = useSearchAndProfile({
    viewMode,
    setViewMode,
    authUser,
    matchPasscodes,
    confirmIfDirty: directEdit.confirmIfDirty,
    closeAdminTools,
    enterSeat: seats.handleJoinOrEnterMultiplayerGame,
    watchGame: spectate.watchGame,
    openGameOverModal: gameOver.openGameOverModal,
    triggerToast,
  });
  // The address bar: `/game/<id>`, `/profile`, `/users/<username>`, Back/Forward, and `?view=sandbox`.
  const route = useGameRoute({
    viewMode,
    activeGameId,
    profileUsername: searchProfile.profileUsername,
    authUser,
    authReady,
    matchPasscodes,
    enterSeat: seats.handleJoinOrEnterMultiplayerGame,
    watchGame: spectate.watchGame,
    leaveToLobby: exits.handleBackToLobby,
    openProfile: searchProfile.openProfile,
    openSettings: searchProfile.openSettings,
    openSandbox: exits.guardedEnterSoloSandbox,
    triggerToast,
  });

  const adminActions = useAdminActions({
    viewMode,
    isCompact,
    activeGameId,
    authUser,
    gameState,
    admin,
    turnHistory,
    layout,
    requireRealBoard: sandbox.requireRealBoard,
    handleAdjudicateTurn: matchActions.handleAdjudicateTurn,
    setSelectedUnitId,
    setHighlightedProvinces,
    triggerToast,
    confirm,
  });

  if (loading && !gameState) return <LoadingScreen />;
  if (errorMsg || !gameState)
    return (
      <ErrorScreen message={errorMsg} onRetry={() => session.fetchGame()} />
    );
  const boardState = directEdit.effectiveGameState ?? gameState;

  return (
    <div
      className={styles.diplomacyAppShell}
      data-layout={isCompact ? 'compact' : 'wide'}
      data-spacing={displayPrefs.uiSpacing}
    >
      <AppHeader
        viewMode={viewMode}
        isCompact={isCompact}
        gameState={boardState}
        activeGameId={activeGameId}
        activeGameSummary={activeGameSummary}
        games={gamesList}
        playerPower={activePower}
        lockedPower={lockedPower}
        displayPrefs={displayPrefs}
        displayPrefsSaveState={displayPrefsSaveState}
        updateDisplayPrefs={updateDisplayPrefs}
        authUser={authUser}
        openAuthPrompt={openAuthPrompt}
        onOpenAccount={() => void searchProfile.openSettings()}
        handleSignOut={exits.handleSignOut}
        handleBackToLobby={exits.handleBackToLobby}
        handleEnterSoloSandbox={exits.guardedEnterSoloSandbox}
        onSaveSandbox={sandbox.handleOpenSaveSandboxModal}
        onResetSandbox={exits.guardedResetSandbox}
        onDeleteSandbox={exits.guardedDeleteSandbox}
        onSwitchToSoloSandbox={exits.guardedSwitchToSoloSandbox}
        onReturnToPreviousGame={exits.guardedReturnToPreviousGame}
        onSelectGame={exits.guardedSwitchToGame}
        onOpenSurrenderModal={seats.handleOpenSurrenderModal}
        toolsDrawerOpen={layout.toolsDrawerOpen}
        setToolsDrawerOpen={layout.setToolsDrawerOpen}
        toolsToggleRef={layout.toolsToggleRef}
        isGameCreator={isGameCreator}
        directEditActive={directEditActive}
        openAdminTools={adminActions.openAdminTools}
        onToggleDirectEdit={adminActions.handleToggleEditBoard}
        turnClockOpen={isGameCreator && admin.adminModalOpen}
        onResolveTurn={adminActions.handleAdminResolveTurn}
        onExitAdmin={adminActions.handleExitAdmin}
        toastBanner={toastBanner}
        historyEntries={turnHistory.entries}
        historyViewIndex={turnHistory.viewIndex}
        historyLocked={adminActions.adminModeActive}
        onSelectHistoryTurn={adminActions.showPastTurn}
        onStepHistoryTurn={adminActions.stepPastTurn}
        onOpenGameOverModal={gameOver.openGameOverModal}
        onOpenSearch={() => searchProfile.setSearchModalOpen(true)}
        onOpenProfile={() => void searchProfile.openProfile(null)}
      />

      {viewMode === 'lobby' ? (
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
            route.passcodeRequest ?? searchProfile.searchPasscodeRequest
          }
          onPasscodeRequestShown={() => {
            route.clearPasscodeRequest();
            searchProfile.clearSearchPasscodeRequest();
          }}
          openHostRequested={searchProfile.pendingHostDialog}
          onHostRequestShown={searchProfile.clearPendingHostDialog}
          onOpenSurrenderModal={seats.handleOpenSurrenderModal}
        />
      ) : viewMode === 'profile' ? (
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
      ) : viewMode === 'settings' ? (
        <AccountSettingsPage
          user={authUser}
          onBackToLobby={exits.handleBackToLobby}
          onOpenProfile={() => void searchProfile.openProfile(null)}
          onOpenAuth={(reason) => openAuthPrompt(reason, 'signin')}
          onUpdated={(u, msg) => {
            setAuthUser(u);
            if (msg) triggerToast(msg);
            fetchGamesList();
            searchProfile.bumpProfileRefresh();
          }}
          onSignOut={() => void exits.handleSignOut()}
        />
      ) : (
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
          onToggleUiSpacing={() =>
            updateDisplayPrefs(toggledUiSpacing(displayPrefs))
          }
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
          handleTimerExpired={handleTimerExpired}
          handleSelectPower={spectate.handleSelectPower}
          spectator={spectate.spectator}
          isGameCreator={isGameCreator}
          directEditActive={directEditActive}
          directEdit={directEdit}
          turnClockSettings={adminActions.turnClockSettings}
        />
      )}

      <AppModals
        gameState={gameState}
        playerPower={activePower}
        sanityModalOpen={matchActions.sanityModalOpen}
        setSanityModalOpen={matchActions.setSanityModalOpen}
        sanityModalIssues={matchActions.sanityModalIssues}
        handleFinalizeClick={matchActions.handleFinalizeClick}
        setSelectedUnitId={setSelectedUnitId}
        setHighlightedProvinces={setHighlightedProvinces}
        surrenderModalOpen={seats.surrenderModalOpen}
        setSurrenderModalOpen={seats.setSurrenderModalOpen}
        surrenderModalGame={seats.surrenderModalGame}
        surrenderModalPower={seats.surrenderModalPower}
        handleSurrenderPower={seats.handleSurrenderPower}
        handleLeaveGame={seats.handleLeaveGame}
        saveSandboxModalOpen={sandbox.saveSandboxModalOpen}
        setSaveSandboxModalOpen={sandbox.setSaveSandboxModalOpen}
        savingSandbox={sandbox.savingSandbox}
        handleSaveSandboxToAccount={sandbox.handleSaveSandboxToAccount}
        fetchGamesList={fetchGamesList}
        triggerToast={triggerToast}
        unacknowledgedAdminEntries={directEdit.unacknowledgedAdminEntries}
        onAcknowledgeAdminEntries={directEdit.handleAcknowledgeAdminEntries}
        acknowledgingAdminEntries={directEdit.acknowledgingAdminEntries}
        authUser={authUser}
        setAuthUser={setAuthUser}
        authModalOpen={auth.authModalOpen}
        setAuthModalOpen={auth.setAuthModalOpen}
        authModalTab={auth.authModalTab}
        authModalReason={auth.authModalReason}
        accountModalOpen={auth.accountModalOpen}
        setAccountModalOpen={auth.setAccountModalOpen}
        confirmModal={confirmModal}
        viewMode={viewMode}
        provinces={shownProvinces}
        activeGameSummary={activeGameSummary}
        gamePasscode={matchPasscodes[activeGameId] ?? null}
        gameOverModalOpen={gameOver.gameOverModalOpen}
        onCloseGameOverModal={gameOver.closeGameOverModal}
        onReturnToLobby={() => {
          gameOver.closeGameOverModal();
          void exits.handleBackToLobby();
        }}
        searchModalOpen={searchProfile.searchModalOpen}
        onCloseSearchModal={() => searchProfile.setSearchModalOpen(false)}
        onSelectSearchGame={(hit) =>
          void searchProfile.handleSelectSearchGame(hit)
        }
        onSelectSearchUser={searchProfile.handleSelectSearchUser}
        onProfileUpdated={searchProfile.bumpProfileRefresh}
      />
    </div>
  );
}

export default App;
