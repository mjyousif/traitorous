import {
  type CSSProperties,
  startTransition,
  useEffect,
  useRef,
  useState,
} from 'react';
import { sendSuggestionDraft, usePressSync } from '../hooks/usePress';
import { useSidebarSelection } from '../hooks/useSidebarSelection';
import { suggestionStore } from '../lib/suggestionStore';
import type { Power, ValidationIssue } from '../types/diplomacy';
import { isGameOver } from '../utils/gameOver';
import { boardShown } from '../utils/historyHelpers';
import { countForeignPlottedOrders } from '../utils/orderProgress';
import { supplyCenterOwners } from '../utils/powerHelpers';
import {
  DEFAULT_SIDEBAR_WIDTH,
  SIDEBAR_RAIL_WIDTH,
} from '../utils/sidebarWidth';
import { boardPieces } from '../utils/themePieces';
import { isBoardReadOnly, isSeatSurrendered } from '../utils/workspaceReadOnly';
import { ErrorBoundary } from './ErrorBoundary';
import { GameMap } from './GameMap';
import styles from './GameWorkspace.module.css';
import type { GameWorkspaceProps } from './gameWorkspaceProps';
import { MacroSidebar } from './MacroSidebar';
import { OrderButtonsContext } from './macro/orderButtonsContext';
import { useDrawWorkspace } from './macro/useDrawPanel';
import { SuggestionPill } from './map/hud/SuggestionPill';
import { PieceScaleContext } from './pieces/pieceScale';
import { ToolsSidebar } from './ToolsSidebar';
import {
  MobilePressSheet,
  useMobilePressSheet,
} from './tools/press/MobilePressSheet';
import { buildPressSectionProps } from './tools/press/pressSectionProps';
import { SidebarResizeHandle } from './ui/SidebarResizeHandle';
import { useHistoryFocus } from './useHistoryFocus';
import { useWorkspaceSuggestion } from './useWorkspaceSuggestion';

export type { GameWorkspaceProps } from './gameWorkspaceProps';

// Stable empties for a past turn, so memoized layers are not rebuilt every render.
const NO_ISSUES: ValidationIssue[] = [];
const NO_PROVINCES: string[] = [];
const NO_POWERS: Power[] = [];

/**
 * The game screen of a sandbox or a match: the tools sidebar (a drawer on a phone), the map
 * with the turn clock over it, and the order sidebar (a pull-up sheet on a phone). A past turn
 * from the turn selector is drawn on the map with nothing on it selectable. A move suggestion
 * from press takes the board the same way: the map holds its orders and the order sidebar is
 * locked, so the player's real orders stay as they are.
 */
export function GameWorkspace({
  viewMode,
  isCompact,
  gameState,
  provinces,
  activeGameSummary,
  playerPower,
  lockedPower,
  leftSidebarCollapsed,
  setLeftSidebarCollapsed,
  rightSidebarCollapsed,
  setRightSidebarCollapsed,
  leftSidebarWidth = DEFAULT_SIDEBAR_WIDTH,
  setLeftSidebarWidth,
  rightSidebarWidth = DEFAULT_SIDEBAR_WIDTH,
  setRightSidebarWidth,
  sheetSnap,
  setSheetSnap,
  toolsDrawerOpen,
  closeToolsDrawer,
  handleDockedBarChange,
  turnHistory,
  historyTurn,
  viewedEntry,
  displayPrefs,
  onToggleUiSpacing,
  selectedUnitId,
  setSelectedUnitId,
  hoveredUnitId,
  setHoveredUnitId,
  highlightedProvinces,
  setHighlightedProvinces,
  simulationResult,
  sandboxMode,
  togglingSandbox = false,
  showSimulationOverlay,
  setShowSimulationOverlay,
  matchTimer,
  handleToggleSandboxMode,
  handleClearForeignPreMoves,
  handleLoadScenario,
  handleOpenSaveSandboxModal,
  handleUpdateOrder,
  handleClearAllOrders,
  handleFinalizeClick,
  handleUnfinalizeClick,
  handleAdjudicateTurn,
  orderPending,
  handleSelectPower,
  spectator,
  isGameCreator,
  directEditActive,
  directEdit,
  turnClockSettings,
}: GameWorkspaceProps) {
  const viewingHistory = historyTurn !== null;
  const ignore = () => {};
  const workspaceRef = useRef<HTMLElement | null>(null);
  const [resizingSidebars, setResizingSidebars] = useState(false);
  const getWorkspaceWidth = () => workspaceRef.current?.clientWidth ?? 0;
  const workspaceStyle = {
    '--left-sidebar-width': `${leftSidebarWidth}px`,
    '--right-sidebar-width': `${rightSidebarWidth}px`,
  } as CSSProperties;
  const [showAllSandboxMoves, setShowAllSandboxMoves] = useState<boolean>(true);
  const {
    activeHistoryFocus,
    pinnedHistoryFocus,
    setHoveredHistoryFocus,
    togglePinnedHistoryFocus,
  } = useHistoryFocus(viewingHistory, historyTurn, turnHistory.powers);
  // On desktop, sidebars float over the map so deferring them to a transition keeps the
  // initial board mount well under 200 ms without shifting the map's layout.
  const [sidebarsReady, setSidebarsReady] = useState(isCompact);
  useEffect(() => {
    if (sidebarsReady) return;
    startTransition(() => setSidebarsReady(true));
  }, [sidebarsReady]);
  const isMultiplayer = viewMode === 'multiplayer';
  const ownPower = lockedPower ?? playerPower;
  const { selectFromSidebar, selectFromMap, suppressUnitMenu } =
    useSidebarSelection(selectedUnitId, setSelectedUnitId);
  // Press is for a multiplayer match: a seated player's, or the public box for a spectator. The
  // summary names the match even while the board shows the player's private sandbox copy.
  const pressGameId =
    viewMode === 'multiplayer' &&
    (lockedPower || spectator) &&
    !activeGameSummary?.is_sandbox
      ? (activeGameSummary?.game_id ?? null)
      : null;
  const { pressToggleRef, pressSheetOpen, openPressSheet, closePressSheet } =
    useMobilePressSheet({
      isCompact,
      pressGameId,
      toolsDrawerOpen,
      closeToolsDrawer,
    });
  const gameOver = isGameOver(gameState);
  usePressSync({
    gameId: pressGameId,
    power: lockedPower,
    passcode: spectator?.passcode,
    seatJoinedAt:
      activeGameSummary?.participants?.[lockedPower ?? '']?.joined_at,
  });
  const {
    suggestion,
    suggestionView,
    sidebarHistoryTurn,
    sidebarBoard,
    lockLabel,
    onReturnToLive,
    pastTurns,
  } = useWorkspaceSuggestion({
    gameState,
    power: pressGameId ? lockedPower : null,
    directEditActive,
    sandboxMode,
    turnHistory,
    viewedEntry,
    historyTurn,
    rightSidebarCollapsed,
    setRightSidebarCollapsed,
  });
  const readOnly = isBoardReadOnly({
    viewingHistory,
    suggestionView,
    spectating: Boolean(spectator),
    seatSurrendered: isSeatSurrendered(gameState, lockedPower),
    sandboxMode,
  });
  const { ownership: boardOwnership, units: boardUnits } = boardShown(
    historyTurn,
    gameState,
  );
  const { drawProps, drawOpen, setDrawOpen, pressDraw } = useDrawWorkspace(
    {
      gameState,
      summary: activeGameSummary,
      provinces,
      seatPower: lockedPower ?? null,
      live:
        isMultiplayer && !sandboxMode && !viewingHistory && !directEditActive,
    },
    () => {
      setRightSidebarCollapsed(false);
      if (isCompact) setSheetSnap('half');
    },
  );
  const pressProps = buildPressSectionProps({
    gameId: pressGameId,
    seatPower: lockedPower,
    gameState,
    provinces,
    summary: activeGameSummary,
    gameOver,
    liveBoard: !sandboxMode && !directEditActive && !viewingHistory,
    onHighlightProvinces: setHighlightedProvinces,
    onProvincePicked: isCompact ? closePressSheet : undefined,
    draw: pressDraw,
    pastTurns,
  });

  return (
    <main
      ref={workspaceRef}
      className={styles.warRoomWorkspace}
      style={workspaceStyle}
      data-testid="game-workspace"
      data-left-collapsed={leftSidebarCollapsed ? 'true' : undefined}
      data-right-collapsed={rightSidebarCollapsed ? 'true' : undefined}
      data-resizing={resizingSidebars ? 'true' : undefined}
    >
      {/* LEFT SIDEBAR: Tools, Legend, Zoom, Standing, Sandbox & Admin */}
      {(isCompact || sidebarsReady) && (
        <ErrorBoundary name="ToolsSidebar" variant="panel">
          <ToolsSidebar
            collapsed={leftSidebarCollapsed}
            onToggleCollapse={() => setLeftSidebarCollapsed((prev) => !prev)}
            cameraPosition={displayPrefs.cameraPosition}
            standingsSort={displayPrefs.standingsSort}
            variant={isCompact ? 'drawer' : 'panel'}
            open={toolsDrawerOpen}
            onClose={closeToolsDrawer}
            activePower={playerPower}
            onSelectPower={handleSelectPower}
            ownership={supplyCenterOwners(boardOwnership, provinces)}
            units={boardUnits}
            finalizedPowers={
              viewingHistory ? NO_POWERS : gameState.finalized_powers
            }
            readyPowers={
              !viewingHistory &&
              isMultiplayer &&
              matchTimer?.stage === 'paused' &&
              !matchTimer.host_paused
                ? matchTimer.ready_powers
                : NO_POWERS
            }
            surrenderedPowers={
              viewingHistory ? NO_POWERS : gameState.surrendered_powers
            }
            issues={viewingHistory ? NO_ISSUES : gameState.issues}
            isMultiplayer={isMultiplayer}
            participants={activeGameSummary?.participants}
            showAllMoves={showAllSandboxMoves}
            onChangeShowAllMoves={setShowAllSandboxMoves}
            sandboxMode={sandboxMode}
            togglingSandbox={togglingSandbox}
            viewingHistory={viewingHistory}
            onToggleSandboxMode={
              spectator ? undefined : handleToggleSandboxMode
            }
            onClearForeignPreMoves={handleClearForeignPreMoves}
            foreignModifiedOrdersCount={countForeignPlottedOrders(
              gameState,
              ownPower,
            )}
            onLoadScenario={handleLoadScenario}
            onSaveSandboxClick={handleOpenSaveSandboxModal}
            adminOverrideActive={directEditActive}
            press={pressProps}
            onOpenPress={isCompact && pressProps ? openPressSheet : undefined}
          />
        </ErrorBoundary>
      )}

      {/* CENTER: Europe Map */}
      <ErrorBoundary name="GameMap" variant="panel">
        <PieceScaleContext.Provider value={displayPrefs.unitSize / 100}>
          <GameMap
            compact={isCompact}
            onDockedBarChange={handleDockedBarChange}
            {...boardPieces(displayPrefs)}
            cameraPosition={displayPrefs.cameraPosition}
            leftSidebarCollapsed={leftSidebarCollapsed}
            rightSidebarCollapsed={rightSidebarCollapsed}
            onToggleLeftSidebar={() => setLeftSidebarCollapsed((prev) => !prev)}
            onToggleRightSidebar={() =>
              setRightSidebarCollapsed((prev) => !prev)
            }
            provinces={provinces}
            units={historyTurn?.units ?? gameState.units}
            orders={
              suggestion?.orders ?? historyTurn?.orders ?? gameState.orders
            }
            suggestion={suggestion?.map}
            ownership={historyTurn?.ownership ?? gameState.ownership}
            activePower={playerPower}
            sandboxMode={sandboxMode}
            commandAllPowers={!isMultiplayer}
            showAllMoves={
              directEditActive ||
              ((!isMultiplayer || sandboxMode) && showAllSandboxMoves)
            }
            directEditActive={directEditActive}
            directEdit={directEdit}
            selectedUnitId={readOnly ? null : selectedUnitId}
            hoveredUnitId={
              viewingHistory
                ? (activeHistoryFocus?.unitId ?? null)
                : readOnly
                  ? null
                  : hoveredUnitId
            }
            highlightedProvinces={
              viewingHistory
                ? (activeHistoryFocus?.provinces ?? NO_PROVINCES)
                : highlightedProvinces
            }
            issues={viewingHistory || suggestion ? NO_ISSUES : gameState.issues}
            simulationResult={
              suggestion ? null : (historyTurn?.resolution ?? simulationResult)
            }
            showSimulationOverlay={
              !suggestion && (viewingHistory || showSimulationOverlay)
            }
            onSelectUnit={readOnly ? ignore : selectFromMap}
            suppressUnitMenu={suppressUnitMenu}
            onHoverUnit={readOnly ? ignore : setHoveredUnitId}
            onUpdateOrder={
              readOnly ? ignore : (suggestion?.stage ?? handleUpdateOrder)
            }
            historyView={readOnly}
            historyPowers={suggestionView ? NO_POWERS : turnHistory.powers}
            historyActions={suggestionView ? undefined : turnHistory.actions}
            phase={historyTurn?.phase ?? gameState.phase}
            season={historyTurn?.season ?? gameState.season}
            builds={
              historyTurn ? (historyTurn.builds ?? null) : gameState.builds
            }
            retreats={
              historyTurn ? (historyTurn.retreats ?? null) : gameState.retreats
            }
            unitOptions={
              viewingHistory ? null : (gameState.unit_options ?? null)
            }
            onClearSimulationOverlay={() => setShowSimulationOverlay(false)}
            onAdjudicateTurn={handleAdjudicateTurn}
            overlay={
              suggestion && suggestionView ? (
                <SuggestionPill
                  suggestion={suggestion}
                  onClose={suggestionStore.clear}
                />
              ) : undefined
            }
          />
        </PieceScaleContext.Provider>
      </ErrorBoundary>

      {/* RIGHT SIDEBAR: Core Gameplay Orders & Unit Command */}
      {(isCompact || sidebarsReady) && (
        <ErrorBoundary name="MacroSidebar" variant="panel">
          <OrderButtonsContext.Provider value={displayPrefs.orderButtons}>
            <MacroSidebar
              collapsed={rightSidebarCollapsed}
              onToggleCollapse={() => setRightSidebarCollapsed((prev) => !prev)}
              cameraPosition={displayPrefs.cameraPosition}
              variant={isCompact ? 'sheet' : 'panel'}
              sheetSnap={sheetSnap}
              onSheetSnapChange={setSheetSnap}
              historyTurn={sidebarHistoryTurn}
              historyPowers={turnHistory.powers}
              historyActions={turnHistory.actions}
              unitMark={boardPieces(displayPrefs).unitMark}
              uiSpacing={displayPrefs.uiSpacing}
              onToggleUiSpacing={onToggleUiSpacing}
              selectedHistoryOrderId={pinnedHistoryFocus?.id ?? null}
              onSelectHistoryPowers={turnHistory.setPowers}
              onSelectHistoryActions={turnHistory.setActions}
              onHoverHistoryOrder={setHoveredHistoryFocus}
              onTogglePinHistoryOrder={togglePinnedHistoryFocus}
              historyLabel={lockLabel}
              historyIsAdmin={viewedEntry?.phase === 'Admin'}
              onReturnToLive={onReturnToLive}
              suggestionDraft={
                suggestion?.mode === 'draft' && !viewingHistory
                  ? {
                      label: suggestion.label,
                      headerPrefix: suggestion.draftHeaderPrefix,
                      hasChanges: suggestion.hasDraftChanges,
                      editablePowers: suggestion.map.editablePowers ?? [],
                      orders: suggestion.draftOrders,
                      boardOrders: suggestion.orders,
                      onStageOrder: suggestion.stage,
                      onRemoveOrder: suggestionStore.removeOrder,
                      onDiscard: suggestionStore.clear,
                      onSend:
                        pressGameId && lockedPower
                          ? () => sendSuggestionDraft(pressGameId, lockedPower)
                          : undefined,
                    }
                  : undefined
              }
              provinces={provinces}
              units={sidebarBoard.units}
              orders={sidebarBoard.orders}
              ownership={sidebarBoard.ownership}
              activePower={playerPower}
              finalizedPowers={gameState.finalized_powers}
              surrenderedPowers={gameState.surrendered_powers}
              sandboxMode={sandboxMode}
              togglingSandbox={togglingSandbox}
              onToggleSandboxMode={
                spectator ? undefined : handleToggleSandboxMode
              }
              selectedUnitId={selectedUnitId}
              hoveredUnitId={hoveredUnitId}
              issues={sidebarBoard.issues}
              simulationResult={simulationResult}
              showSimulationOverlay={showSimulationOverlay}
              phase={sidebarBoard.phase}
              season={sidebarBoard.season}
              year={sidebarBoard.year}
              builds={sidebarBoard.builds}
              retreats={sidebarBoard.retreats}
              unitOptions={sidebarBoard.unit_options}
              isMultiplayer={viewMode === 'multiplayer'}
              isGameCreator={isGameCreator}
              gameOver={gameOver}
              directEditActive={directEditActive}
              directEdit={directEdit}
              turnClockSettings={turnClockSettings}
              participants={activeGameSummary?.participants}
              lobbyStatus={activeGameSummary?.status}
              onSelectUnit={selectFromSidebar}
              onSelectPower={handleSelectPower}
              spectator={spectator}
              draw={drawProps}
              drawOpen={drawOpen}
              onDrawOpenChange={setDrawOpen}
              onOpenPress={isCompact && pressProps ? openPressSheet : undefined}
              pressToggleRef={pressToggleRef}
              onHoverUnit={setHoveredUnitId}
              onHighlightProvinces={setHighlightedProvinces}
              onUpdateOrder={handleUpdateOrder}
              onClearAllOrders={handleClearAllOrders}
              onFinalizeClick={() => handleFinalizeClick(false)}
              onUnfinalizeClick={handleUnfinalizeClick}
              onAdjudicateTurn={handleAdjudicateTurn}
              onSaveSandboxClick={handleOpenSaveSandboxModal}
              orderPending={orderPending}
            />
          </OrderButtonsContext.Provider>
        </ErrorBoundary>
      )}

      {!isCompact && !leftSidebarCollapsed && setLeftSidebarWidth && (
        <SidebarResizeHandle
          side="left"
          width={leftSidebarWidth}
          otherOccupiedWidth={
            rightSidebarCollapsed ? SIDEBAR_RAIL_WIDTH : rightSidebarWidth
          }
          getWorkspaceWidth={getWorkspaceWidth}
          onWidthChange={setLeftSidebarWidth}
          onResizeStateChange={setResizingSidebars}
        />
      )}

      {!isCompact && !rightSidebarCollapsed && setRightSidebarWidth && (
        <SidebarResizeHandle
          side="right"
          width={rightSidebarWidth}
          otherOccupiedWidth={
            leftSidebarCollapsed ? SIDEBAR_RAIL_WIDTH : leftSidebarWidth
          }
          getWorkspaceWidth={getWorkspaceWidth}
          onWidthChange={setRightSidebarWidth}
          onResizeStateChange={setResizingSidebars}
        />
      )}

      {isCompact && pressProps && (
        <ErrorBoundary name="MobilePressSheet" variant="panel">
          <MobilePressSheet
            open={pressSheetOpen}
            onClose={closePressSheet}
            press={pressProps}
          />
        </ErrorBoundary>
      )}
    </main>
  );
}
