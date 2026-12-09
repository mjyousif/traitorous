import type React from 'react';
import { lazy, Suspense, useState } from 'react';
import { getPowerMeta } from '../map/mapPackStore';

import { cx } from '../utils/cx';
import { isOpeningTurn } from '../utils/openings';
import { computeOrderProgress } from '../utils/orderProgress';
import { turnLabel } from '../utils/turnFormat';
import styles from './MacroSidebar.module.css';

const AdminDirectEditSidebar = lazy(() =>
  import('./macro/AdminDirectEditSidebar').then((m) => ({
    default: m.AdminDirectEditSidebar,
  })),
);
const AdminTurnClockSidebar = lazy(() =>
  import('./macro/AdminTurnClockSidebar').then((m) => ({
    default: m.AdminTurnClockSidebar,
  })),
);

import { useClearAllConfirm } from './macro/ClearAllBar';
import { CollapsedRail } from './macro/CollapsedRail';
import { DrawSidebar } from './macro/DrawSidebar';
import { HistoryTurnPanel } from './macro/HistoryTurnPanel';
import { HypotheticalSidebar } from './macro/HypotheticalSidebar';
import { MacroLiveBody } from './macro/MacroLivePanel';
import { MacroSheet } from './macro/MacroSheet';
import type { MacroSidebarProps } from './macro/macroSidebarProps';
import { openingsParts } from './macro/OpeningsList';
import { OrderFooter } from './macro/OrderFooter';
import {
  DrawButton,
  HistoryLockBar,
  HypotheticalButton,
  PhaseContext,
  PowerHeader,
} from './macro/PowerHeader';
import { SpectatorBar } from './macro/SpectatorBar';
import { SuggestionDraftSidebar } from './macro/SuggestionDraftSidebar';
import { UnitOrderList } from './macro/UnitOrderList';
import { useCompactOrders } from './macro/useCompactOrders';
import { useOpeningsPanel } from './macro/useOpeningsPanel';
import { useOrderConsensus } from './macro/useOrderConsensus';
import { usePanelCardScroll } from './macro/usePanelCardScroll';
import chromeStyles from './ui/SidebarChrome.module.css';
import { SidebarCornerToggle } from './ui/SidebarCornerToggle';

export type { MacroSidebarProps } from './macro/macroSidebarProps';

export const MacroSidebar: React.FC<MacroSidebarProps> = (props) => {
  const {
    provinces,
    units,
    orders,
    ownership,
    activePower,
    finalizedPowers,
    surrenderedPowers = [],
    sandboxMode,
    togglingSandbox = false,
    selectedUnitId,
    hoveredUnitId,
    issues,
    simulationResult,
    showSimulationOverlay,
    phase = 'Movement',
    season = 'Spring',
    year = 0,
    builds = null,
    retreats = null,
    unitOptions = null,
    isMultiplayer = false,
    isGameCreator = false,
    gameOver = false,
    onSelectPower,
    onSelectUnit,
    onHoverUnit,
    onHighlightProvinces,
    onUpdateOrder,
    onClearAllOrders,
    onFinalizeClick,
    onUnfinalizeClick,
    onAdjudicateTurn,
    orderPending,
    participants,
    lobbyStatus,
    collapsed = false,
    onToggleCollapse,
    cameraPosition = 'top-left',
    variant = 'panel',
    sheetSnap = 'peek',
    historyTurn = null,
    unitMark = 'icons',
    uiSpacing,
    onToggleUiSpacing,
    selectedHistoryOrderId = null,
    onHoverHistoryOrder,
    onTogglePinHistoryOrder,
    historyLabel = null,
    historyIsAdmin = false,
    onReturnToLive,
    directEditActive = false,
    directEdit,
    turnClockSettings,
    suggestionDraft,
    spectator,
    draw,
    drawOpen: controlledDrawOpen,
    onDrawOpenChange,
  } = props;
  const powerMeta = getPowerMeta(activePower);
  const isFinalized = finalizedPowers.includes(activePower);
  const isSurrendered = surrenderedPowers.includes(activePower);
  const isAdjustmentPhase = phase === 'Adjustments' || season === 'Winter';
  const isRetreatPhase = phase === 'Retreats';

  const consensusInfo = useOrderConsensus({
    isMultiplayer,
    lobbyStatus,
    participants,
    surrenderedPowers,
    finalizedPowers,
    isGameCreator,
    gameOver,
    isAdjustmentPhase,
    isRetreatPhase,
    builds,
    retreats,
    units,
  });

  const computed = computeOrderProgress({
    units,
    orders,
    ownership,
    provinces,
    activePower,
    issues,
    builds,
    isAdjustmentPhase,
    isRetreatPhase,
  });
  // A spectator is sent every order masked, so nothing about them is "unconfirmed".
  const progress = spectator ? { ...computed, unconfirmedCount: 0 } : computed;
  const { myBlockingIssues, unconfirmedCount } = progress;
  const isSheet = variant === 'sheet';
  const { compactOrders, toggleCompactOrders: handleToggleCompactOrders } =
    useCompactOrders(uiSpacing, onToggleUiSpacing);

  const panelScrollRef = usePanelCardScroll({
    enabled: !isSheet && !collapsed,
    selectedUnitId,
    activePower,
  });

  // Book openings on the first turn, for a power the player orders (a past turn or a press
  // suggestion on the board hides them, since the cards are locked then, and so does a host
  // panel that replaces the order panel).
  const openings = useOpeningsPanel({
    available:
      isOpeningTurn({ season, year, phase }) &&
      !spectator &&
      !isSurrendered &&
      !gameOver &&
      historyLabel === null &&
      !suggestionDraft &&
      !directEditActive &&
      !turnClockSettings?.isOpen,
    power: activePower,
    units,
    turn: turnLabel({ season, year, phase }),
  });

  const { isClearingAll, clearAllButton, clearAllBar, clearAllFooter } =
    useClearAllConfirm({
      disabled: isSurrendered || Boolean(spectator),
      compact: compactOrders,
      clearing: orderPending?.clearing,
      phaseKey: season + phase,
      onClearAllOrders,
    });

  const [internalDrawOpen, setInternalDrawOpen] = useState(false);
  const drawOpen = controlledDrawOpen ?? internalDrawOpen;
  const setDrawOpen = (open: boolean) => {
    if (controlledDrawOpen === undefined) setInternalDrawOpen(open);
    onDrawOpenChange?.(open);
  };
  const [prevProposal, setPrevProposal] = useState(draw?.proposal ?? null);
  const currentProposal = draw?.proposal ?? null;
  if (prevProposal !== currentProposal) {
    setPrevProposal(currentProposal);
    if (prevProposal !== null && currentProposal === null && drawOpen) {
      setDrawOpen(false);
    }
  }
  if (drawOpen && !draw) setDrawOpen(false);

  // The pieces of the expanded panel. The desktop panel and the phone sheet arrange the same
  // pieces differently, so neither copies the other.
  const opening = openingsParts(openings, activePower, compactOrders);
  const drawButton =
    draw && (draw.canPropose || draw.proposal) ? (
      <DrawButton
        hasProposal={Boolean(draw.proposal)}
        compact={compactOrders}
        onClick={() => setDrawOpen(true)}
      />
    ) : null;
  const hypotheticalButton =
    isMultiplayer && props.onToggleSandboxMode && !spectator && !gameOver ? (
      <HypotheticalButton
        sandboxMode={sandboxMode}
        togglingSandbox={togglingSandbox}
        compact={compactOrders}
        onToggle={props.onToggleSandboxMode}
      />
    ) : null;

  const phaseContext = (
    <PhaseContext
      activePower={activePower}
      progress={progress}
      isAdjustmentPhase={isAdjustmentPhase}
      isRetreatPhase={isRetreatPhase}
    />
  );

  // Everything inside the scrolling list of builds and unit cards, or the openings in its place.
  const unitList = opening.list ?? (
    <UnitOrderList
      activePower={activePower}
      powerMeta={powerMeta}
      progress={progress}
      provinces={provinces}
      units={units}
      orders={orders}
      ownership={ownership}
      retreats={retreats}
      unitOptions={unitOptions}
      selectedUnitId={selectedUnitId}
      hoveredUnitId={hoveredUnitId}
      simulationResult={simulationResult}
      simActive={showSimulationOverlay || sandboxMode}
      isAdjustmentPhase={isAdjustmentPhase}
      isRetreatPhase={isRetreatPhase}
      isSheet={isSheet}
      // A spectator or a surrendered seat gets the read-only rows: no order buttons that only
      // look pressable.
      compactOrders={compactOrders || Boolean(spectator) || isSurrendered}
      hideFilterBar={isClearingAll}
      unitMark={unitMark}
      onSelectUnit={onSelectUnit}
      onHoverUnit={onHoverUnit}
      onHighlightProvinces={onHighlightProvinces}
      onUpdateOrder={onUpdateOrder}
    />
  );

  // Finalize or unlock, then Resolve or the multiplayer consensus card.
  const footerActions = clearAllFooter ?? (
    <OrderFooter
      powerMeta={powerMeta}
      isFinalized={isFinalized}
      isSurrendered={isSurrendered}
      blockingIssueCount={myBlockingIssues.length}
      unconfirmedCount={unconfirmedCount}
      isMultiplayer={isMultiplayer}
      gameOver={gameOver}
      isAdjustmentPhase={isAdjustmentPhase}
      isRetreatPhase={isRetreatPhase}
      consensusInfo={consensusInfo}
      orderPending={orderPending}
      onFinalizeClick={onFinalizeClick}
      onUnfinalizeClick={onUnfinalizeClick}
      onAdjudicateTurn={onAdjudicateTurn}
    />
  );

  // A past turn, a move suggestion or watching without a seat: the live orders stay inert.
  const locked = historyLabel !== null || Boolean(spectator);
  const lockBar =
    historyLabel !== null ? (
      <HistoryLockBar
        historyLabel={historyLabel}
        historyIsAdmin={historyIsAdmin}
        onReturnToLive={onReturnToLive}
      />
    ) : (
      spectator && (
        <SpectatorBar
          controls={spectator}
          activePower={activePower}
          participants={participants}
          gameOver={gameOver}
          onSelectPower={onSelectPower}
        />
      )
    );

  if ((directEditActive && directEdit) || turnClockSettings?.isOpen) {
    const shared = { ...props, variant, sheetSnap, collapsed, progress };
    return (
      <Suspense fallback={null}>
        {directEditActive && directEdit ? (
          <AdminDirectEditSidebar {...shared} directEdit={directEdit} />
        ) : (
          <AdminTurnClockSidebar {...shared} settings={turnClockSettings!} />
        )}
      </Suspense>
    );
  }

  // Collapsed Rail View (Desktop only; phone uses BottomSheet peek/snap)
  if (collapsed && variant !== 'sheet') {
    return (
      <aside
        className={cx(chromeStyles.sidebarShell, styles.macroSidebar)}
        data-side="right"
        data-collapsed="true"
        data-testid="macro-sidebar-collapsed"
        aria-label="Tactical Orders Collapsed"
      >
        {onToggleCollapse &&
          cameraPosition !== 'top-right' &&
          cameraPosition !== 'bottom-right' && (
            <SidebarCornerToggle
              side="right"
              collapsed={true}
              onToggle={onToggleCollapse}
            />
          )}
        <CollapsedRail
          activePower={activePower}
          progress={progress}
          onToggleCollapse={onToggleCollapse}
          cameraPosition={cameraPosition}
        />
      </aside>
    );
  }

  if (historyTurn) {
    return (
      <HistoryTurnPanel
        {...props}
        variant={variant}
        historyTurn={historyTurn}
        historyLabel={historyLabel ?? ''}
        compactOrders={compactOrders}
        onToggleCompactOrders={handleToggleCompactOrders}
        selectedOrderId={selectedHistoryOrderId}
        onHoverOrder={onHoverHistoryOrder}
        onTogglePinOrder={onTogglePinHistoryOrder}
      />
    );
  }

  if (suggestionDraft) {
    return (
      <SuggestionDraftSidebar
        {...props}
        variant={variant}
        sheetSnap={sheetSnap}
        isAdjustmentPhase={isAdjustmentPhase}
        isRetreatPhase={isRetreatPhase}
        compactOrders={compactOrders}
        draft={suggestionDraft}
      />
    );
  }

  if (drawOpen && draw) {
    return (
      <DrawSidebar
        {...props}
        variant={variant}
        sheetSnap={sheetSnap}
        draw={draw}
        onClose={() => setDrawOpen(false)}
      />
    );
  }

  const expandedHypothetical = !isMultiplayer || sandboxMode;
  const hypotheticalNode = expandedHypothetical ? (
    <HypotheticalSidebar
      {...props}
      variant={variant}
      sheetSnap={sheetSnap}
      isHypothetical={sandboxMode}
      isAdjustmentPhase={isAdjustmentPhase}
      isRetreatPhase={isRetreatPhase}
      compactOrders={compactOrders}
      togglingSandbox={togglingSandbox}
      openingsButton={opening.button}
      openingsList={opening.list}
    />
  ) : null;

  if (hypotheticalNode && variant === 'sheet') return hypotheticalNode;

  // Phone: slim pull-up sheet with Finalize in the peek and cards in the raised body.
  if (variant === 'sheet') {
    return (
      <MacroSheet
        {...props}
        sheetSnap={sheetSnap}
        powerMeta={powerMeta}
        progress={progress}
        isSurrendered={isSurrendered}
        isFinalized={isFinalized}
        isMultiplayer={isMultiplayer}
        gameOver={gameOver}
        isAdjustmentPhase={isAdjustmentPhase}
        isRetreatPhase={isRetreatPhase}
        consensusInfo={consensusInfo}
        locked={locked}
        spectating={Boolean(spectator)}
        lockBar={lockBar}
        clearAllBar={clearAllBar}
        clearAllFooter={clearAllFooter}
        clearAllButton={clearAllButton}
        openingsButton={opening.button}
        drawButton={drawButton}
        hypotheticalButton={hypotheticalButton}
        isClearingAll={isClearingAll}
        phaseContext={phaseContext}
        unitList={unitList}
        canSwitchPower={false}
      />
    );
  }

  // Expanded Core-Gameplay Sidebar
  return (
    <aside
      className={cx(chromeStyles.sidebarShell, styles.macroSidebar)}
      data-side="right"
      data-expanded="true"
      data-testid="macro-sidebar"
      data-history-locked={!expandedHypothetical && locked ? 'true' : undefined}
      data-clearing-locked={
        !expandedHypothetical && isClearingAll ? 'true' : undefined
      }
      data-spectating={!expandedHypothetical && spectator ? 'true' : undefined}
      aria-label={
        expandedHypothetical
          ? sandboxMode
            ? 'Hypothetical Mode Orders'
            : 'Sandbox Orders'
          : 'Tactical Command & Orders'
      }
    >
      {onToggleCollapse &&
        cameraPosition !== 'top-right' &&
        cameraPosition !== 'bottom-right' && (
          <SidebarCornerToggle
            side="right"
            collapsed={false}
            onToggle={onToggleCollapse}
          />
        )}
      {hypotheticalNode ?? (
        <MacroLiveBody
          locked={locked}
          spectating={Boolean(spectator)}
          lockBar={lockBar}
          clearAllBar={clearAllBar}
          powerHeader={
            <PowerHeader
              variant="panel"
              activePower={activePower}
              progress={progress}
              isSurrendered={isSurrendered}
              isFinalized={isFinalized}
              locked={locked}
              clearAllButton={clearAllButton}
              openingsButton={opening.button}
              drawButton={drawButton}
              hypotheticalButton={hypotheticalButton}
              isClearingAll={isClearingAll}
            />
          }
          phaseContext={phaseContext}
          panelScrollRef={panelScrollRef}
          isSurrendered={isSurrendered}
          isClearingAll={isClearingAll}
          selectedUnitId={selectedUnitId}
          onSelectUnit={onSelectUnit}
          unitList={unitList}
          footerActions={footerActions}
        />
      )}
    </aside>
  );
};
