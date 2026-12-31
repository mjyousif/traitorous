import { useRef, useState } from 'react';
import styles from './App.module.css';
import { AppContent } from './components/AppContent';
import { AppHeader } from './components/AppHeader';
import { AppModals } from './components/AppModals';
import { ErrorScreen, LoadingScreen } from './components/AppStatusScreens';
import { useMapOptionsValue } from './components/map/mapOptions';
import { useConfirm } from './components/modal/ConfirmModal';
import { withTerritoryNames } from './data/provinceAbbreviations';
import type { StudioHeaderState } from './components/studio/studioHeaderTypes';
import { useActiveMapSync } from './hooks/useActiveMapSync';
import { useAdminActions } from './hooks/useAdminActions';
import { useAdminMode } from './hooks/useAdminMode';
import { useAppSync } from './hooks/useAppSync';
import { useAuthSession, useOpenAuthPrompt } from './hooks/useAuthSession';
import { useBoardExits } from './hooks/useBoardExits';
import { useCompactLayout } from './hooks/useCompactLayout';
import { useDisplayPrefs } from './hooks/useDisplayPrefs';
import { useFeatureFlags } from './hooks/useFeatureFlags';
import { useGameRoute } from './hooks/useGameRoute';
import { useGameSession } from './hooks/useGameSession';
import { useMatchActions } from './hooks/useMatchActions';
import { MatchRulesContext, useMatchRulesValue } from './hooks/useMatchRules';
import { useSandboxSession } from './hooks/useSandboxSession';
import { useSearchAndProfile } from './hooks/useSearchAndProfile';
import { useSeatActions } from './hooks/useSeatActions';
import { useSpectate } from './hooks/useSpectate';
import { useStudioNavigation } from './hooks/useStudioNavigation';
import { useToast } from './hooks/useToast';
import { useTopNav } from './hooks/useTopNav';
import { useTurnClockProps } from './hooks/useTurnClockProps';
import { useTurnHistory } from './hooks/useTurnHistory';
import { useAppWaitingRoom } from './hooks/useWaitingRoom';
import { useWorkspaceLayout } from './hooks/useWorkspaceLayout';
import type { SimulationResult } from './types/diplomacy';
import { resolvePlayerPower } from './utils/adminHelpers';
import { toggledUiSpacing } from './utils/displayPrefs';
import { initialViewMode } from './utils/gameRoute';
import { turnLabel } from './utils/timerHelpers';
import { isBoardView, type ViewMode } from './utils/viewMode';

export function App() {
  const [viewMode, setViewMode] = useState<ViewMode>(initialViewMode);
  const [simulationResult, setSimulationResult] =
    useState<SimulationResult | null>(null);
  const session = useGameSession({ viewMode, setSimulationResult });
  useActiveMapSync(viewMode, session.gameState?.map_id);
  const { activeGameId, matchPasscodes, gamesList, gameState } = session;
  const auth = useAuthSession();
  const { authUser, authReady, setAuthUser } = auth;
  const { flags: featureFlags, ready: featuresReady } = useFeatureFlags();
  const { prefs: displayPrefs, updatePrefs: updateDisplayPrefs } =
    useDisplayPrefs(featureFlags.aeroTheme);
  const mapOptions = useMapOptionsValue(displayPrefs, updateDisplayPrefs);
  // Names as this player wants them shown (full or abbreviated). Game logic keeps `provinces`.
  const shownProvinces = withTerritoryNames(
    session.provinces,
    displayPrefs.territoryNames,
  );
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [hoveredUnitId, setHoveredUnitId] = useState<string | null>(null);
  const [highlightedProvinces, setHighlightedProvinces] = useState<string[]>(
    [],
  );
  const [studioHeader, setStudioHeader] = useState<StudioHeaderState | null>(
    null,
  );
  const isCompact = useCompactLayout();
  const layout = useWorkspaceLayout({ viewMode, activeGameId, isCompact });
  const { toastBanner, triggerToast, dismissToast } = useToast();
  const openAuthPrompt = useOpenAuthPrompt(setViewMode, triggerToast);
  const { confirm, confirmModal } = useConfirm();
  const goLiveRef = useRef<() => void>(() => {});
  // Hypothetical Mode, the scenario reset and saving a sandbox.
  const sandbox = useSandboxSession({
    viewMode,
    setViewMode,
    activeGameId,
    setActiveGameId: session.setActiveGameId,
    setActiveGameSummary: session.setActiveGameSummary,
    gameState,
    playerPower: session.playerPower,
    authUser,
    openAuthPrompt,
    triggerToast,
    goLive: () => goLiveRef.current(),
    setLoading: session.setLoading,
    setSelectedUnitId,
    applyServerState: session.applyServerState,
    fetchGame: session.fetchGame,
    fetchGamesList: session.fetchGamesList,
  });
  const turnHistory = useTurnHistory({
    gameId: activeGameId,
    sandboxGameId: sandbox.sandboxMode ? sandbox.sandboxGameId : null,
    liveTurnKey: gameState
      ? `${turnLabel(gameState)}:${gameState.board_revision}`
      : '',
    passcode: matchPasscodes[activeGameId] ?? null,
    enabled: isBoardView(viewMode),
  });
  goLiveRef.current = turnHistory.goLive;
  const admin = useAdminMode({
    viewMode,
    activeGameId,
    activeGameSummary: session.activeGameSummary,
    lockedPower: session.lockedPower,
    gameState,
    provinces: session.provinces,
    authUser,
    passcode: matchPasscodes[activeGameId],
    applyServerState: session.applyServerState,
    fetchGamesList: session.fetchGamesList,
    triggerToast,
    confirm,
  });
  const { isGameCreator, directEditActive, directEdit, closeAdminTools } =
    admin;
  // In multiplayer Hypothetical Mode, Standings and unit selection can switch the commanded power on the ephemeral branch.
  const activePower = resolvePlayerPower(
    viewMode,
    session.lockedPower,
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
    soundPrefs: displayPrefs,
    triggerToast,
    setSelectedUnitId,
    setSimulationResult,
  });
  // Orders, finalizing, resolving the turn and the turn clock.
  const matchActions = useMatchActions({
    viewMode,
    activeGameId,
    lockedPower: session.lockedPower,
    gameState,
    provinces: shownProvinces,
    playerPower: activePower,
    directEditActive,
    sandboxMode: sandbox.sandboxMode,
    sandboxGameId: sandbox.sandboxGameId,
    draftGameId: sandbox.draftGameId,
    requireRealBoard: sandbox.requireRealBoard,
    setHypotheticalMatchTimer: sandbox.setHypotheticalMatchTimer,
    triggerToast,
    setSelectedUnitId,
    applyServerState: session.applyServerState,
    beginOptimisticOrder: session.beginOptimisticOrder,
    settleOptimisticOrder: session.settleOptimisticOrder,
    clearPendingOrders: session.clearPendingOrders,
    fetchGamesList: session.fetchGamesList,
  });
  const seats = useSeatActions({
    viewMode,
    setViewMode,
    activeGameId,
    setActiveGameId: session.setActiveGameId,
    activeGameSummary: session.activeGameSummary,
    setActiveGameSummary: session.setActiveGameSummary,
    lockedPower: session.lockedPower,
    setLockedPower: session.setLockedPower,
    setProvinces: session.setProvinces,
    setLoading: session.setLoading,
    boardRequestSeq: session.boardRequestSeq,
    applyServerState: session.applyServerState,
    fetchGamesList: session.fetchGamesList,
    authUser,
    openAuthPrompt,
    sandboxMode: sandbox.sandboxMode,
    sandboxGameId: sandbox.sandboxGameId,
    draftGameId: sandbox.draftGameId,
    setSandboxGameId: sandbox.setSandboxGameId,
    setSandboxMode: sandbox.setSandboxMode,
    setShowSimulationOverlay: sandbox.setShowSimulationOverlay,
    clearLastHypotheticalBranch: sandbox.clearLastHypotheticalBranch,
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
  const waitingRoom = useAppWaitingRoom({
    viewMode,
    session,
    authUser,
    triggerToast,
    releaseSeat: seats.handleReleaseSeat,
  });
  const exits = useBoardExits({
    setViewMode,
    authUser,
    viewMode,
    seats,
    clearSession: session.resetSession,
    clearSandbox: sandbox.clearSandbox,
    triggerToast,
    confirmIfDirty: directEdit.confirmIfDirty,
    confirm,
    closeAdminTools,
    goLive: turnHistory.goLive,
    handleLoadScenario: sandbox.handleLoadScenario,
    fetchGamesList: session.fetchGamesList,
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
  const mapStudioEnabled = featureFlags.mapStudio;
  const studioNav = useStudioNavigation({
    enabled: mapStudioEnabled,
    setViewMode,
    setActiveGameId: session.setActiveGameId,
    setActiveGameSummary: session.setActiveGameSummary,
    setLockedPower: session.setLockedPower,
    setProvinces: session.setProvinces,
    setLoading: session.setLoading,
    setSelectedUnitId,
    setSandboxGameId: sandbox.setSandboxGameId,
    setSandboxMode: sandbox.setSandboxMode,
    setShowSimulationOverlay: sandbox.setShowSimulationOverlay,
    clearLastHypotheticalBranch: sandbox.clearLastHypotheticalBranch,
    boardRequestSeq: session.boardRequestSeq,
    applyServerState: session.applyServerState,
    confirmIfDirty: directEdit.confirmIfDirty,
    closeAdminTools,
    openNewGame: searchProfile.openNewGame,
    triggerToast,
  });
  const topNav = useTopNav(
    viewMode,
    mapStudioEnabled,
    searchProfile,
    studioNav,
    exits,
    () => sandbox.setSaveSandboxModalOpen(false),
  );

  // When signed out on a non-legal route, keep the URL at `/` (the GuestLanding page).
  const signedOutGate =
    authReady && !authUser && viewMode !== 'privacy' && viewMode !== 'terms';
  const route = useGameRoute({
    viewMode: signedOutGate ? 'lobby' : viewMode,
    lobbyTab: signedOutGate ? undefined : topNav.routeProps.lobbyTab,
    onLobbyTabRoute: topNav.routeProps.onLobbyTabRoute,
    ...searchProfile.routeProps,
    activeGameId,
    studioMapId: studioNav.studioMapId,
    authUser,
    authReady,
    matchPasscodes,
    enterSeat: seats.handleJoinOrEnterMultiplayerGame,
    watchGame: spectate.watchGame,
    leaveToLobby: exits.handleBackToLobby,
    ...searchProfile.routeOpeners,
    openStudio: studioNav.openStudio,
    featuresReady,
    mapStudioEnabled,
    triggerToast,
  });
  const adminActions = useAdminActions({
    viewMode,
    isCompact,
    activeGameId,
    authUser,
    gameState,
    activeGameSummary: session.activeGameSummary,
    setActiveGameSummary: session.setActiveGameSummary,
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
  const turnClock = useTurnClockProps({
    viewMode,
    gameState,
    activeGameSummary: session.activeGameSummary,
    timer: sandbox.matchTimer,
    seatPower: session.lockedPower,
    isGameCreator,
    hypothetical: !!sandbox.sandboxGameId,
    postTimerAction: matchActions.postTimerAction,
    onExpire: handleTimerExpired,
  });
  const matchRules = useMatchRulesValue(gameState);
  if (route.resolvingStudioRoute) return <LoadingScreen />;
  if (isBoardView(viewMode) && session.errorMsg && !gameState) {
    return (
      <ErrorScreen
        message={session.errorMsg}
        onRetry={() => session.fetchGame()}
      />
    );
  }
  const boardState = directEdit.effectiveGameState ?? gameState;

  return (
    <MatchRulesContext.Provider value={matchRules}>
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
          activeGameSummary={session.activeGameSummary}
          games={gamesList}
          playerPower={activePower}
          lockedPower={session.lockedPower}
          sandboxMode={sandbox.sandboxMode}
          onOpenDisplaySettings={() => void searchProfile.openDisplay()}
          authUser={authUser}
          openAuthPrompt={openAuthPrompt}
          onOpenAccount={() => void searchProfile.openSettings()}
          onOpenNotifications={() => void searchProfile.openNotifications()}
          onOpenStats={() => void searchProfile.openStats()}
          handleSignOut={exits.handleSignOut}
          {...topNav.headerProps}
          onSaveSandbox={sandbox.handleOpenSaveSandboxModal}
          onResetSandbox={exits.guardedResetSandbox}
          onDeleteSandbox={exits.guardedDeleteSandbox}
          onReturnToPreviousGame={exits.guardedReturnToPreviousGame}
          onSelectGame={exits.guardedSwitchToGame}
          onOpenSurrenderModal={seats.handleOpenSurrenderModal}
          toolsDrawerOpen={layout.toolsDrawerOpen}
          setToolsDrawerOpen={layout.setToolsDrawerOpen}
          toolsToggleRef={layout.toolsToggleRef}
          isGameCreator={isGameCreator}
          directEditActive={directEditActive}
          openAdminTools={adminActions.openAdminTools}
          openPlayerManagement={
            viewMode === 'multiplayer' && !session.activeGameSummary?.is_sandbox
              ? adminActions.openPlayerManagement
              : undefined
          }
          onToggleDirectEdit={adminActions.handleToggleEditBoard}
          turnClockOpen={isGameCreator && admin.adminModalOpen}
          playerManagementOpen={isGameCreator && admin.playerManagementOpen}
          onResolveTurn={adminActions.handleAdminResolveTurn}
          onExitAdmin={adminActions.handleExitAdmin}
          toastBanner={toastBanner}
          onDismissToast={dismissToast}
          historyEntries={turnHistory.entries}
          historyViewIndex={turnHistory.viewIndex}
          historyLocked={adminActions.adminModeActive}
          onSelectHistoryTurn={adminActions.showPastTurn}
          onStepHistoryTurn={adminActions.stepPastTurn}
          onOpenGameOverModal={gameOver.openGameOverModal}
          onOpenSearch={
            isBoardView(viewMode) || viewMode === 'studio'
              ? undefined
              : () => searchProfile.setSearchModalOpen(true)
          }
          onOpenProfile={() => void searchProfile.openProfile(null)}
          onOpenStudio={
            mapStudioEnabled ? () => void studioNav.openStudio(null) : undefined
          }
          studioHeader={
            viewMode === 'studio' && mapStudioEnabled ? studioHeader : null
          }
          playtestReturnMapId={
            mapStudioEnabled ? studioNav.playtestReturnMapId : null
          }
          onReturnToStudio={
            mapStudioEnabled ? studioNav.handleReturnToStudio : undefined
          }
          turnClock={turnClock}
        />
        <AppContent
          viewMode={viewMode}
          isCompact={isCompact}
          authUser={authUser}
          setAuthUser={setAuthUser}
          openAuthPrompt={openAuthPrompt}
          gamesList={gamesList}
          loadingGames={session.loadingGames}
          authReady={authReady}
          myGamesLoaded={session.myGamesOwner === (authUser?.id ?? null)}
          fetchGamesList={session.fetchGamesList}
          boardState={boardState}
          shownProvinces={shownProvinces}
          activeGameSummary={session.activeGameSummary}
          activePower={activePower}
          lockedPower={session.lockedPower}
          displayPrefs={displayPrefs}
          aeroThemeEnabled={featureFlags.aeroTheme}
          onChangeDisplayPrefs={updateDisplayPrefs}
          mapOptions={mapOptions}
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
          layout={layout}
          turnHistory={turnHistory}
          sandbox={sandbox}
          matchActions={{ ...matchActions, handleTimerExpired }}
          seats={seats}
          waitingRoom={waitingRoom}
          gamePasscode={matchPasscodes[activeGameId] ?? null}
          spectate={spectate}
          exits={exits}
          directEditActive={directEditActive}
          directEdit={directEdit}
          adminActions={adminActions}
          searchProfile={searchProfile}
          routePasscodeRequest={route.passcodeRequest}
          clearRoutePasscodeRequest={route.clearPasscodeRequest}
          studioNav={studioNav}
          mapStudioEnabled={mapStudioEnabled}
          onStudioHeaderChange={setStudioHeader}
          copyrightAgent={featureFlags.copyrightAgent}
          triggerToast={triggerToast}
          {...topNav.contentProps}
        />
        <AppModals
          gameState={gameState}
          playerPower={activePower}
          sanityModalOpen={matchActions.sanityModalOpen}
          setSanityModalOpen={matchActions.setSanityModalOpen}
          sanityModalIssues={matchActions.sanityModalIssues}
          finalizingOrders={matchActions.orderPending.finalizing}
          handleFinalizeClick={matchActions.handleFinalizeClick}
          setSelectedUnitId={setSelectedUnitId}
          setHighlightedProvinces={setHighlightedProvinces}
          surrenderModalOpen={seats.surrenderModalOpen}
          setSurrenderModalOpen={seats.setSurrenderModalOpen}
          surrenderModalGame={seats.surrenderModalGame}
          surrenderModalPower={seats.surrenderModalPower}
          handleSurrenderPower={seats.handleSurrenderPower}
          handleReleaseSeat={seats.handleReleaseSeat}
          handleHideGame={seats.handleHideGame}
          handleDeleteSavedSandbox={seats.handleDeleteSavedSandbox}
          saveSandboxModalOpen={sandbox.saveSandboxModalOpen}
          setSaveSandboxModalOpen={sandbox.setSaveSandboxModalOpen}
          saveSandboxFromLobby={sandbox.saveSandboxFromLobby}
          mapStudioEnabled={mapStudioEnabled}
          savingSandbox={sandbox.savingSandbox}
          canIncludeHypotheticalMoves={sandbox.canIncludeHypotheticalMoves}
          handleSaveSandboxToAccount={sandbox.handleSaveSandboxToAccount}
          triggerToast={triggerToast}
          unacknowledgedAdminEntries={directEdit.unacknowledgedAdminEntries}
          onAcknowledgeAdminEntries={directEdit.handleAcknowledgeAdminEntries}
          acknowledgingAdminEntries={directEdit.acknowledgingAdminEntries}
          {...auth.modalProps}
          passwordRecoveryOpen={auth.passwordRecoveryOpen}
          onClosePasswordRecovery={auth.closePasswordRecovery}
          confirmModal={confirmModal}
          viewMode={viewMode}
          provinces={shownProvinces}
          activeGameSummary={session.activeGameSummary}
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
        />
      </div>
    </MatchRulesContext.Provider>
  );
}

export default App;
