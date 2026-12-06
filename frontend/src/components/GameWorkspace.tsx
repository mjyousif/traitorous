import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { sendPress, usePressSync } from '../hooks/usePress';
import { useSidebarSelection } from '../hooks/useSidebarSelection';
import { finishedOrders, useSuggestionBoard } from '../hooks/useSuggestion';
import { suggestionStore } from '../lib/suggestionStore';
import type { Power, ValidationIssue } from '../types/diplomacy';
import { supplyCenterOwners } from '../utils/powerHelpers';
import {
  DEFAULT_SIDEBAR_WIDTH,
  SIDEBAR_RAIL_WIDTH,
} from '../utils/sidebarWidth';
import { boardPieces } from '../utils/themePieces';
import { turnLabel } from '../utils/timerHelpers';
import { GameMap } from './GameMap';
import styles from './GameWorkspace.module.css';
import type { GameWorkspaceProps } from './gameWorkspaceProps';
import { MacroSidebar } from './MacroSidebar';
import type { HistoryHighlightFocus } from './macro/HistoryTurnPanel';
import { OrderButtonsContext } from './macro/orderButtonsContext';
import { SuggestionPill } from './map/hud/SuggestionPill';
import { ToolsSidebar } from './ToolsSidebar';
import type { PressSectionProps } from './tools/PressSection';
import {
  MobilePressSheet,
  useMobilePressSheet,
} from './tools/press/MobilePressSheet';
import { SidebarResizeHandle } from './ui/SidebarResizeHandle';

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
  // A theme with pieces of its own (1901, Aero) draws them whatever style and marks are picked.
  const pieces = boardPieces(displayPrefs);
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
  const [hoveredHistoryFocus, setHoveredHistoryFocus] =
    useState<HistoryHighlightFocus | null>(null);
  const [pinnedHistoryFocus, setPinnedHistoryFocus] =
    useState<HistoryHighlightFocus | null>(null);
  const [prevHistoryTurn, setPrevHistoryTurn] = useState(historyTurn);
  const [prevHistoryPowers, setPrevHistoryPowers] = useState(
    turnHistory.powers,
  );
  if (
    prevHistoryTurn !== historyTurn ||
    prevHistoryPowers !== turnHistory.powers
  ) {
    setPrevHistoryTurn(historyTurn);
    setPrevHistoryPowers(turnHistory.powers);
    setHoveredHistoryFocus(null);
    setPinnedHistoryFocus(null);
  }
  const activeHistoryFocus = viewingHistory
    ? (hoveredHistoryFocus ?? pinnedHistoryFocus)
    : null;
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
  const gameOver = Boolean(gameState.winner);
  usePressSync({
    gameId: pressGameId,
    power: lockedPower,
    passcode: spectator?.passcode,
  });
  const suggestion = useSuggestionBoard({
    gameState,
    power: pressGameId ? lockedPower : null,
    blocked: directEditActive || viewingHistory,
    sandboxMode,
  });
  const suggestionView =
    suggestion?.mode !== undefined && suggestion.mode !== 'draft';
  const prevSuggestionModeRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const mode = suggestion?.mode;
    if (
      mode === 'draft' &&
      prevSuggestionModeRef.current !== 'draft' &&
      rightSidebarCollapsed
    ) {
      setRightSidebarCollapsed(false);
    }
    prevSuggestionModeRef.current = mode;
  }, [suggestion?.mode, rightSidebarCollapsed, setRightSidebarCollapsed]);
  const readOnly = viewingHistory || suggestionView || Boolean(spectator);
  const boardOwnership =
    historyTurn?.phase === 'Admin' && historyTurn.resolution?.new_ownership
      ? historyTurn.resolution.new_ownership
      : (historyTurn?.ownership ?? gameState.ownership);
  const boardUnits =
    historyTurn?.phase === 'Admin' && historyTurn.resolution?.new_units
      ? historyTurn.resolution.new_units
      : (historyTurn?.units ?? gameState.units);
  const pressProps: Omit<PressSectionProps, 'visible' | 'variant'> | undefined =
    pressGameId
      ? {
          gameId: pressGameId,
          power: lockedPower,
          surrendered: lockedPower
            ? (gameState.surrendered_powers ?? []).includes(lockedPower)
            : false,
          provinces,
          units: gameState.units,
          participants: activeGameSummary?.participants,
          turn: turnLabel(gameState),
          // Orders can be suggested, shown and taken while the live turn is on the board.
          suggestTurn:
            !gameOver && !sandboxMode && !directEditActive && !viewingHistory
              ? turnLabel(gameState)
              : null,
          onHighlightProvinces: setHighlightedProvinces,
          onProvincePicked: isCompact ? closePressSheet : undefined,
        }
      : undefined;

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
        onToggleSandboxMode={spectator ? undefined : handleToggleSandboxMode}
        onClearForeignPreMoves={handleClearForeignPreMoves}
        foreignModifiedOrdersCount={
          gameState.units
            .filter((u) => u.power !== ownPower)
            .filter((u) => {
              const o = gameState.orders[u.id];
              return o && (o.order_type !== 'HOLD' || o.is_explicit);
            }).length
        }
        onLoadScenario={handleLoadScenario}
        onSaveSandboxClick={handleOpenSaveSandboxModal}
        adminOverrideActive={directEditActive}
        press={pressProps}
        onOpenPress={isCompact && pressProps ? openPressSheet : undefined}
      />

      {/* CENTER: Europe Map */}
      <GameMap
        compact={isCompact}
        onDockedBarChange={handleDockedBarChange}
        pieceStyle={pieces.pieceStyle}
        unitMark={pieces.unitMark}
        cameraPosition={displayPrefs.cameraPosition}
        leftSidebarCollapsed={leftSidebarCollapsed}
        rightSidebarCollapsed={rightSidebarCollapsed}
        onToggleLeftSidebar={() => setLeftSidebarCollapsed((prev) => !prev)}
        onToggleRightSidebar={() => setRightSidebarCollapsed((prev) => !prev)}
        provinces={provinces}
        units={historyTurn?.units ?? gameState.units}
        orders={historyTurn?.orders ?? suggestion?.orders ?? gameState.orders}
        suggestion={suggestion?.map}
        ownership={historyTurn?.ownership ?? gameState.ownership}
        activePower={playerPower}
        sandboxMode={sandboxMode}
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
          historyTurn?.resolution ?? (suggestion ? null : simulationResult)
        }
        showSimulationOverlay={
          viewingHistory || (showSimulationOverlay && !suggestion)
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
        builds={historyTurn ? (historyTurn.builds ?? null) : gameState.builds}
        retreats={
          historyTurn ? (historyTurn.retreats ?? null) : gameState.retreats
        }
        unitOptions={viewingHistory ? null : (gameState.unit_options ?? null)}
        onClearSimulationOverlay={() => setShowSimulationOverlay(false)}
        onAdjudicateTurn={handleAdjudicateTurn}
        overlay={
          suggestion && suggestion.mode !== 'draft' && !viewingHistory ? (
            <SuggestionPill
              suggestion={suggestion}
              onClose={suggestionStore.clear}
            />
          ) : undefined
        }
      />

      {/* RIGHT SIDEBAR: Core Gameplay Orders & Unit Command */}
      <OrderButtonsContext.Provider value={displayPrefs.orderButtons}>
        <MacroSidebar
          collapsed={rightSidebarCollapsed}
          onToggleCollapse={() => setRightSidebarCollapsed((prev) => !prev)}
          cameraPosition={displayPrefs.cameraPosition}
          variant={isCompact ? 'sheet' : 'panel'}
          sheetSnap={sheetSnap}
          onSheetSnapChange={setSheetSnap}
          historyTurn={historyTurn}
          historyPowers={turnHistory.powers}
          historyActions={turnHistory.actions}
          unitMark={pieces.unitMark}
          uiSpacing={displayPrefs.uiSpacing}
          onToggleUiSpacing={onToggleUiSpacing}
          selectedHistoryOrderId={pinnedHistoryFocus?.id ?? null}
          onSelectHistoryPowers={turnHistory.setPowers}
          onSelectHistoryActions={turnHistory.setActions}
          onHoverHistoryOrder={setHoveredHistoryFocus}
          onTogglePinHistoryOrder={(focus) =>
            setPinnedHistoryFocus((prev) =>
              prev?.id === focus.id ? null : focus,
            )
          }
          historyLabel={
            viewedEntry
              ? turnLabel(viewedEntry)
              : suggestion?.mode === 'view'
                ? suggestion.label
                : null
          }
          historyIsAdmin={viewedEntry?.phase === 'Admin'}
          onReturnToLive={
            viewedEntry ? turnHistory.goLive : suggestionStore.clear
          }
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
                      ? async () => {
                          const currentDraft = suggestionStore.getState().draft;
                          if (!currentDraft) return;
                          const sendable = finishedOrders(currentDraft.orders);
                          if (
                            sendable.length === 0 ||
                            sendable.length <
                              Object.keys(currentDraft.orders).length
                          ) {
                            return;
                          }
                          await sendPress(pressGameId, {
                            power: lockedPower,
                            recipients: currentDraft.members,
                            anonymous: Boolean(currentDraft.anonymous),
                            body: '',
                            orders: sendable,
                            ...(currentDraft.sourceMessageId
                              ? { reply_to_id: currentDraft.sourceMessageId }
                              : {}),
                          });
                          suggestionStore.clear();
                        }
                      : undefined,
                }
              : undefined
          }
          provinces={provinces}
          units={gameState.units}
          orders={gameState.orders}
          ownership={gameState.ownership}
          activePower={playerPower}
          finalizedPowers={gameState.finalized_powers}
          surrenderedPowers={gameState.surrendered_powers}
          sandboxMode={sandboxMode}
          togglingSandbox={togglingSandbox}
          onToggleSandboxMode={spectator ? undefined : handleToggleSandboxMode}
          selectedUnitId={selectedUnitId}
          hoveredUnitId={hoveredUnitId}
          issues={gameState.issues}
          simulationResult={simulationResult}
          showSimulationOverlay={showSimulationOverlay}
          phase={gameState.phase}
          season={gameState.season}
          year={gameState.year}
          builds={gameState.builds}
          retreats={gameState.retreats}
          unitOptions={gameState.unit_options}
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
        <MobilePressSheet
          open={pressSheetOpen}
          onClose={closePressSheet}
          press={pressProps}
        />
      )}
    </main>
  );
}
