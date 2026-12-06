import { useMemo, useState } from 'react';
import styles from './App.module.css';
import { AppContent } from './components/AppContent';
import { AppHeader } from './components/AppHeader';
import { AppModals } from './components/AppModals';
import { ErrorScreen, LoadingScreen } from './components/AppStatusScreens';
import { useConfirm } from './components/modal/ConfirmModal';
import { withTerritoryNames } from './data/provinceAbbreviations';
import { useActiveMapSync } from './hooks/useActiveMapSync';
import { useAdminActions } from './hooks/useAdminActions';
import { useAdminMode } from './hooks/useAdminMode';
import { useAppSync } from './hooks/useAppSync';
import { useAuthSession } from './hooks/useAuthSession';
import { useBoardExits } from './hooks/useBoardExits';
import { useCompactLayout } from './hooks/useCompactLayout';
import { useDisplayPrefs } from './hooks/useDisplayPrefs';
import { useFeatureFlags } from './hooks/useFeatureFlags';
import { useGameRoute } from './hooks/useGameRoute';
import { useGameSession } from './hooks/useGameSession';
import { useMatchActions } from './hooks/useMatchActions';
import { useSandboxSession } from './hooks/useSandboxSession';
import { useSearchAndProfile } from './hooks/useSearchAndProfile';
import { useSeatActions } from './hooks/useSeatActions';
import { useSpectate } from './hooks/useSpectate';
import { useStudioNavigation } from './hooks/useStudioNavigation';
import { useToast } from './hooks/useToast';
import { useTurnHistory } from './hooks/useTurnHistory';
import { useWorkspaceLayout } from './hooks/useWorkspaceLayout';
import type { SimulationResult } from './types/diplomacy';
import { resolvePlayerPower } from './utils/adminHelpers';
import { toggledUiSpacing } from './utils/displayPrefs';
import { initialViewMode } from './utils/gameRoute';
import { getConsensusStatusInfo } from './utils/orderHelpers';
import { getRequiredPowers } from './utils/orderProgress';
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
  const [displaySettingsOpen, setDisplaySettingsOpen] = useState(false);
  const isCompact = useCompactLayout();
  const layout = useWorkspaceLayout({ viewMode, activeGameId, isCompact });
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
  const { flags: featureFlags, ready: featuresReady } = useFeatureFlags();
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
    boardRequestSeq: session.boardRequestSeq,
    applyServerState,
    confirmIfDirty: directEdit.confirmIfDirty,
    closeAdminTools,
    triggerToast,
  });
  // The address bar: `/game/<id>`, `/profile`, `/users/<username>`, `/studio`, Back/Forward, and `?view=sandbox`.
  const route = useGameRoute({
    viewMode,
    activeGameId,
    profileUsername: searchProfile.profileUsername,
    studioMapId: studioNav.studioMapId,
    authUser,
    authReady,
    matchPasscodes,
    enterSeat: seats.handleJoinOrEnterMultiplayerGame,
    watchGame: spectate.watchGame,
    leaveToLobby: exits.handleBackToLobby,
    openProfile: searchProfile.openProfile,
    openSettings: searchProfile.openSettings,
    openStudio: studioNav.openStudio,
    openSandbox: exits.guardedEnterSoloSandbox,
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

  const turnClockConsensusInfo = useMemo(() => {
    if (viewMode !== 'multiplayer' || !gameState) return undefined;
    const surrenderedPowers = gameState.surrendered_powers ?? [];
    const requiredPowers = getRequiredPowers({
      isMultiplayer: true,
      participants: activeGameSummary?.participants,
      surrenderedPowers,
      isAdjustmentPhase: gameState.phase === 'Adjustments',
      isRetreatPhase: gameState.phase === 'Retreats',
      builds: gameState.builds ?? null,
      retreats: gameState.retreats ?? null,
      units: gameState.units,
    });
    return getConsensusStatusInfo({
      isMultiplayer: true,
      lobbyStatus: activeGameSummary?.status,
      participants: activeGameSummary?.participants,
      surrenderedPowers,
      requiredPowers,
      finalizedPowers: gameState.finalized_powers,
      isGameCreator,
      gameOver: Boolean(gameState.winner),
    });
  }, [
    viewMode,
    gameState,
    activeGameSummary?.participants,
    activeGameSummary?.status,
    isGameCreator,
  ]);

  if ((loading && !gameState) || route.resolvingStudioRoute)
    return <LoadingScreen />;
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
        onOpenDisplaySettings={() => setDisplaySettingsOpen(true)}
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
        onOpenSearch={
          isBoardView(viewMode)
            ? undefined
            : () => searchProfile.setSearchModalOpen(true)
        }
        onOpenProfile={() => void searchProfile.openProfile(null)}
        onOpenStudio={
          mapStudioEnabled ? () => void studioNav.openStudio(null) : undefined
        }
        playtestReturnMapId={
          mapStudioEnabled ? studioNav.playtestReturnMapId : null
        }
        onReturnToStudio={
          mapStudioEnabled ? studioNav.handleReturnToStudio : undefined
        }
        turnClock={{
          timer: sandbox.matchTimer,
          seatPower: lockedPower,
          isHost: isGameCreator,
          hypothetical: !!sandbox.sandboxGameId,
          consensusInfo: turnClockConsensusInfo,
          inactiveReason:
            viewMode !== 'multiplayer'
              ? 'Turn clock is used in multiplayer matches.'
              : gameState.winner
                ? 'Match concluded.'
                : activeGameSummary?.status !== 'active'
                  ? 'Turn clock starts once the match is active.'
                  : undefined,
          onStart: () => matchActions.postTimerAction('start'),
          onVote: (choice) =>
            matchActions.postTimerAction('vote', {
              power: lockedPower,
              choice,
            }),
          onExtend: (active) =>
            matchActions.postTimerAction('extend', {
              power: lockedPower,
              active,
            }),
          onReady: (active) =>
            matchActions.postTimerAction('ready', {
              power: lockedPower,
              active,
            }),
          onExpire: handleTimerExpired,
        }}
      />

      <AppContent
        viewMode={viewMode}
        isCompact={isCompact}
        authUser={authUser}
        setAuthUser={setAuthUser}
        openAuthPrompt={openAuthPrompt}
        gamesList={gamesList}
        loadingGames={loadingGames}
        fetchGamesList={fetchGamesList}
        boardState={boardState}
        shownProvinces={shownProvinces}
        activeGameSummary={activeGameSummary}
        activePower={activePower}
        lockedPower={lockedPower}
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
        layout={layout}
        turnHistory={turnHistory}
        sandbox={sandbox}
        matchActions={{ ...matchActions, handleTimerExpired }}
        seats={seats}
        spectate={spectate}
        exits={exits}
        directEditActive={directEditActive}
        directEdit={directEdit}
        isGameCreator={isGameCreator}
        adminActions={adminActions}
        searchProfile={searchProfile}
        routePasscodeRequest={route.passcodeRequest}
        clearRoutePasscodeRequest={route.clearPasscodeRequest}
        studioNav={studioNav}
        mapStudioEnabled={mapStudioEnabled}
        triggerToast={triggerToast}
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
        displaySettingsOpen={displaySettingsOpen}
        onCloseDisplaySettings={() => setDisplaySettingsOpen(false)}
        displayPrefs={displayPrefs}
        displayPrefsSaveState={displayPrefsSaveState}
        onChangeDisplayPrefs={updateDisplayPrefs}
      />
    </div>
  );
}

export default App;
