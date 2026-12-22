import type React from 'react';
import { forwardRef, startTransition, useEffect, useState } from 'react';
import { useMapPack } from '../map/mapPackStore';
import type {
  Order,
  Power,
  ProvinceInfo,
  SimulationResult,
  Unit,
  UnitMoveOptions,
  UnitType,
  ValidationIssue,
} from '../types/diplomacy';
import type { StagedChangeEntry } from '../utils/adminHelpers';
import type { CameraPosition, ScrollAction } from '../utils/displayPrefs';
import type { HistoryActionType } from '../utils/historyHelpers';
import { getActiveOrderButton } from '../utils/orderHelpers';
import type { BoardPieceStyle, BoardUnitMark } from '../utils/themePieces';
import styles from './GameMap.module.css';
import { PieceLiftFilter } from './MapPiece';
import { MapFrame, useMapDesk } from './map/desk/MapDesk';
import { useGameMap } from './map/hooks/useGameMap';
import { BuildMenu } from './map/hud/BuildMenu';
import { CoastPicker } from './map/hud/CoastPicker';
import { MapCameraControls } from './map/hud/MapCameraControls';
import { UnitMenu } from './map/hud/UnitMenu';
import { AdminOwnershipChangesLayer } from './map/layers/AdminOwnershipChangesLayer';
import { BuildTokensLayer } from './map/layers/BuildTokensLayer';
import { MapNamesLayer } from './map/layers/MapNamesLayer';
import { NativeImpassableLayer } from './map/layers/NativeImpassableLayer';
import { OrderArrowsLayer } from './map/layers/OrderArrowsLayer';
import { OrderOutcomeLabelsLayer } from './map/layers/OrderOutcomeLabelsLayer';
import { ProvincesLayer } from './map/layers/ProvincesLayer';
import {
  StaticBackgroundLayer,
  StaticDefsLayer,
  StaticForegroundLayer,
} from './map/layers/StaticLayers';
import { SupplyCentersLayer } from './map/layers/SupplyCentersLayer';
import { TerritoryShiftPatternDefs } from './map/layers/TerritoryShiftPatternDefs';
import { UnitsLayer } from './map/layers/UnitsLayer';

export interface GameMapHandle {
  stepZoom: (delta: number) => void;
  resetCamera: () => void;
  getZoom: () => number;
}

export interface DirectEditMapHandlers {
  inspectedProvince: string | null;
  setInspectedProvince: (prov: string | null) => void;
  relocatingUnitId: string | null;
  setRelocatingUnitId: (unitId: string | null) => void;
  stagedChanges?: StagedChangeEntry[];
  diffLines?: string[];
  committing?: boolean;
  discardChanges?: () => void;
  /** Asks for confirmation, then discards every staged (unapplied) board edit. */
  clearStagedChanges?: () => void | Promise<void>;
  onUndoStagedChange?: (changeId: string) => void;
  applyChanges?: () => void | Promise<boolean>;
  handleToggleDirectEdit?: () => void | Promise<void>;
  onStageRelocateUnit: (
    unitId: string,
    targetProv: string,
    targetCoast?: string | null,
  ) => boolean;
  onStageSpawnOrUpdateUnit: (
    province: string,
    power: Power,
    unitType: UnitType,
    coast?: string | null,
  ) => boolean;
  onStageDestroyUnit: (unitId: string) => void;
  onStageOwnership: (province: string, power: Power | null) => void;
  onStageUnitOrder: (order: Order) => void;
}

export interface GameMapProps {
  provinces: Record<string, ProvinceInfo>;
  units: Unit[];
  orders: Record<string, Order>;
  ownership: Record<string, Power>;
  activePower: Power;
  sandboxMode: boolean;
  /** A solo or saved sandbox: every power's pieces and build slots can be picked up. */
  commandAllPowers?: boolean;
  /** Optional override for live order visibility: true draws all powers, false draws only activePower. */
  showAllMoves?: boolean;
  directEditActive?: boolean;
  directEdit?: DirectEditMapHandlers;
  selectedUnitId: string | null;
  /** The selected unit was picked on the sidebar, whose card already has its controls: show no menu. */
  suppressUnitMenu?: boolean;
  hoveredUnitId: string | null;
  highlightedProvinces: string[];
  issues: ValidationIssue[];
  simulationResult: SimulationResult | null;
  showSimulationOverlay: boolean;
  phase?: string;
  season?: string;
  builds?: Record<Power, { count: number; homes: string[] }> | null;
  retreats?: Record<Power, Record<string, string[]>> | null;
  unitOptions?: Record<string, UnitMoveOptions> | null;
  onSelectUnit: (unitId: string | null) => void;
  onHoverUnit: (unitId: string | null) => void;
  onUpdateOrder: (order: Order) => void;
  onClearSimulationOverlay: () => void;
  onAdjudicateTurn: () => void;
  onZoomChange?: (zoomPercent: number) => void;
  /** This player's own display choice. It changes nothing for anyone else. */
  pieceStyle: BoardPieceStyle;
  unitMark: BoardUnitMark;
  /** Where desktop map zoom controls sit, and sidebar states for rail merging. */
  cameraPosition?: CameraPosition;
  /** What a two-finger scroll over the map does (Display Settings). */
  scrollAction?: ScrollAction;
  leftSidebarCollapsed?: boolean;
  rightSidebarCollapsed?: boolean;
  onToggleLeftSidebar?: () => void;
  onToggleRightSidebar?: () => void;
  /** Full territory names or upper-case abbreviations on the map. */
  overlay?: React.ReactNode;
  /** Phone layout: raises zoom ceiling, frames player's units, and puts zoom buttons on the map. */
  compact?: boolean;
  /** A phone sheet or drawer covers the map, so nothing on it takes focus or taps. */
  covered?: boolean;
  /** Phone only: notifies App when the docked unit bar appears/hides so the sheet lowers. */
  onDockedBarChange?: (visible: boolean) => void;
  /** Past turn from the turn selector: read-only, all powers drawn with resolution status. */
  historyView?: boolean;
  /** History only: draw only these powers' orders. Empty or omitted draws everyone's. */
  historyPowers?: readonly Power[];
  /** History only (Movement phase): draw only these action types. Empty draws all types. */
  historyActions?: readonly HistoryActionType[];
  /** A move suggestion from press is on the map in place of the player's orders. */
  suggestion?: SuggestionMapMode | null;
}

/** How the map shows a move suggestion (`hooks/useSuggestion`). Received suggestions have `editablePowers: null`. */
export interface SuggestionMapMode {
  editablePowers: Power[] | null;
  unitIds: ReadonlySet<string>;
}

export const GameMap = forwardRef<GameMapHandle, GameMapProps>(
  function GameMap(props, ref) {
    const { viewBoxString, centerX, centerY, provinceGeometry, layout } =
      useMapPack();
    const {
      provinces,
      units,
      orders,
      ownership,
      displayOwnership,
      territoryPatterns,
      territoryPatternByProv,
      activePower,
      sandboxMode: _sandboxMode,
      directEditActive,
      directEdit,
      phase,
      selectedUnitId,
      hoveredUnitId,
      highlightedProvinces,
      simulationResult,
      showSimulationOverlay: _showSimulationOverlay,
      onSelectUnit,
      onHoverUnit,
      onUpdateOrder,
      onClearSimulationOverlay: _onClearSimulationOverlay,
      onAdjudicateTurn: _onAdjudicateTurn,
      overlay,
      pieceStyle,
      unitMark,
      compact,
      historyView,
      historyPowers = [],
      unitsByProv,
      containerRef,
      svgRef,
      cameraGroupRef,
      isAdjustmentPhase,
      isRetreatPhase,
      getProvincePoint,
      describePiece,
      cameraRef,
      scaleZoom,
      stepZoom,
      resetCamera,
      gestures,
      dragMovedRef,
      selectedBuildOrder,
      selectedBuildProv,
      selectedUnit,
      selectedUnitOptions,
      reachableMap,
      issuesByProvince,
      controllableBuildHomes,
      openBuildHomes,
      selectedDisbandsSettled,
      touchHitRadius,
      interaction,
      interactionMode,
      pendingAuxOrigin,
      pendingCoastChoice,
      directEditCoastChoice,
      setDirectEditCoastChoice,
      inspectedProvince,
      relocatingUnit,
      handleDirectEditClickProvince,
      hoveredProv,
      clearSelection,
      commitMoveOrRetreatOrder,
      menuPlacement,
      dockRef,
      showBuildMenu,
      showUnitMenu,
      orderLayerContext,
      unitLayerContext,
    } = useGameMap(props, ref);
    useMapDesk(containerRef);

    // Paint the map canvas and provinces first; defer labels, arrows, and pieces to a
    // transition so cold board mount doesn't block the main thread in a single long task.
    const [layersReady, setLayersReady] = useState(false);
    useEffect(() => {
      startTransition(() => setLayersReady(true));
    }, []);

    return (
      <div
        ref={containerRef}
        className={styles.mapViewportContainer}
        data-testid="map-viewport-container"
        data-map-viewport=""
        inert={props.covered}
      >
        {/* Top map overlays: desktop keeps independent absolute positioning via display: contents;
            phone stacks them cleanly inside a single flex column so active overlays never collide. */}
        <div className={styles.mapTopOverlays} data-testid="map-top-overlays">
          {overlay}
        </div>

        {/* Coast Disambiguation Popup */}
        {!directEditActive && selectedUnit && pendingCoastChoice && (
          <CoastPicker
            compact={compact}
            dockRef={dockRef}
            provinces={provinces}
            choice={pendingCoastChoice}
            onPick={(c) =>
              commitMoveOrRetreatOrder(
                selectedUnit,
                pendingCoastChoice.target,
                c,
              )
            }
            onCancel={interaction.cancelCoastChoice}
          />
        )}

        {/* Direct-Edit Coast Disambiguation Popup */}
        {directEditActive && directEdit && directEditCoastChoice && (
          <CoastPicker
            compact={compact}
            dockRef={dockRef}
            provinces={provinces}
            choice={{
              target: directEditCoastChoice.target,
              coasts: directEditCoastChoice.coasts,
            }}
            onPick={(c) => {
              directEdit.onStageRelocateUnit(
                directEditCoastChoice.unitId,
                directEditCoastChoice.target,
                c,
              );
              onSelectUnit(directEditCoastChoice.unitId);
              setDirectEditCoastChoice(null);
            }}
            onCancel={() => setDirectEditCoastChoice(null)}
          />
        )}

        {/* DRAGGABLE COMPACT FLOATING TACTICAL MENU (FOR BUILD SLOTS IN WINTER ADJUSTMENTS) */}
        {!directEditActive &&
          showBuildMenu &&
          selectedBuildProv &&
          selectedUnitId && (
            <BuildMenu
              compact={compact}
              placement={menuPlacement}
              provinces={provinces}
              slotId={selectedUnitId}
              home={selectedBuildProv}
              order={selectedBuildOrder}
              power={controllableBuildHomes[selectedBuildProv] || activePower}
              onUpdateOrder={onUpdateOrder}
              onClose={clearSelection}
            />
          )}

        {/* DRAGGABLE COMPACT FLOATING TACTICAL MENU (FOR UNITS) */}
        {!directEditActive && showUnitMenu && selectedUnit && (
          <UnitMenu
            compact={compact}
            placement={menuPlacement}
            provinces={provinces}
            unit={selectedUnit}
            order={orders[selectedUnit.id]}
            isRetreatPhase={isRetreatPhase}
            isAdjustmentPhase={isAdjustmentPhase}
            disbandsSettled={selectedDisbandsSettled}
            interaction={interaction}
            onUpdateOrder={onUpdateOrder}
          />
        )}

        {/* Main Interactive SVG Map */}
        <svg
          ref={svgRef}
          viewBox={viewBoxString}
          className={styles.europeSvgCanvas}
          data-map-relocating={relocatingUnit ? 'true' : undefined}
          {...gestures.pointerHandlers}
        >
          <defs>
            <StaticDefsLayer />

            <PieceLiftFilter />

            <TerritoryShiftPatternDefs patterns={territoryPatterns} />
          </defs>

          <g
            ref={cameraGroupRef}
            data-testid="map-camera-group"
            className={styles.cameraSceneGroup}
            transform={`translate(${cameraRef.current.x}, ${cameraRef.current.y}) scale(${cameraRef.current.zoom})`}
            style={{ transformOrigin: `${centerX}px ${centerY}px` }}
          >
            {/* 1. AUTHENTIC OCEAN & EUROPEAN CONTINENT SILHOUETTE BACKDROP */}
            <StaticBackgroundLayer />

            {/* 2. INTERACTIVE PROVINCE POLYGONS (Sea, Land, Coastal & Split Coasts) */}
            <ProvincesLayer
              provinces={provinces}
              ownership={displayOwnership}
              isAdjustmentPhase={isAdjustmentPhase}
              directEditActive={directEditActive}
              relocatingUnit={relocatingUnit}
              buildHomes={openBuildHomes}
              selectedUnit={selectedUnit}
              selectedUnitOptions={selectedUnitOptions}
              selectedBuildProv={selectedBuildProv}
              reachableMap={reachableMap}
              interactionMode={interactionMode}
              units={units}
              holdActive={
                selectedUnit !== null &&
                getActiveOrderButton(
                  interactionMode,
                  orders[selectedUnit.id],
                  interaction.moveModeChosen,
                ) === 'HOLD'
              }
              pendingAuxOrigin={pendingAuxOrigin}
              hoveredProv={hoveredProv}
              highlightedProvinces={highlightedProvinces}
              issuesByProvince={issuesByProvince}
              territoryPatternByProv={territoryPatternByProv}
              onClickProvince={
                directEditActive && directEdit
                  ? handleDirectEditClickProvince
                  : interaction.onClickProvince
              }
              onHoverProvince={interaction.onHoverProvince}
            />

            {/* 3. AUTHENTIC FOREGROUND BORDERS, COASTLINES, ISLANDS, SWITZERLAND & COMPASS ROSE */}
            <StaticForegroundLayer />
            <NativeImpassableLayer />

            {/* 3B. ADMIN DIRECT-EDIT SELECTED PROVINCE OUTLINE (preserves owner fill inside) */}
            {directEditActive &&
              inspectedProvince &&
              provinceGeometry[inspectedProvince] && (
                <g
                  className="admin-inspected-province-outline"
                  data-testid="admin-inspected-province-outline"
                  data-province-id={inspectedProvince}
                  pointerEvents="none"
                >
                  <path
                    d={provinceGeometry[inspectedProvince].path}
                    fill="none"
                    stroke="#0f172a"
                    strokeWidth={7}
                    strokeOpacity={0.65}
                    strokeLinejoin="round"
                  />
                  <path
                    d={provinceGeometry[inspectedProvince].path}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth={3.5}
                    strokeLinejoin="round"
                  />
                </g>
              )}

            {/* 4. AUTHENTIC HAND-TYPESET PROVINCE & SEA ZONE NAMES */}
            {layersReady && <MapNamesLayer provinces={provinces} />}

            {/* 5. SUPPLY CENTER STAR EMBLEMS (34 Supply Centers) */}
            <SupplyCentersLayer
              provinces={provinces}
              ownership={displayOwnership}
              pieceStyle={pieceStyle}
            />

            {/* 6. TACTICAL ORDER VECTORS LAYER */}
            {layersReady && (
              <OrderArrowsLayer units={units} ctx={orderLayerContext} />
            )}

            {/* 6D. WINTER ADJUSTMENTS BUILD TOKENS LAYER */}
            {layersReady &&
              (isAdjustmentPhase || (historyView && phase === 'Admin')) &&
              !directEditActive && (
                <BuildTokensLayer
                  buildHomes={controllableBuildHomes}
                  orders={orders}
                  selectedUnitId={selectedUnitId}
                  hoveredUnitId={hoveredUnitId}
                  pieceStyle={pieceStyle}
                  unitMark={unitMark}
                  getProvincePoint={getProvincePoint}
                  getProvinceNamePoint={(p) => layout[p]?.name}
                  describePiece={describePiece}
                  touchHitRadius={touchHitRadius}
                  dragMovedRef={dragMovedRef}
                  onSelectUnit={onSelectUnit}
                  onHoverUnit={onHoverUnit}
                />
              )}

            {/* 7. UNITS LAYER (Armies & Fleets + Lift + Explicit-Hold Rings + Warning Badges + Dislodged/Disband Tags) */}
            {layersReady && <UnitsLayer units={units} ctx={unitLayerContext} />}

            {/* 7A. PAST TURN OUTCOME LABELS (over the pieces, clear of each other) */}
            {historyView && (
              <OrderOutcomeLabelsLayer units={units} ctx={orderLayerContext} />
            )}

            {/* 7B. ADMIN OWNERSHIP OVERRIDE BADGES (Turn History "Admin" Phase) */}
            {layersReady &&
              historyView &&
              phase === 'Admin' &&
              simulationResult?.new_ownership &&
              !directEditActive && (
                <AdminOwnershipChangesLayer
                  beforeOwnership={ownership}
                  afterOwnership={simulationResult.new_ownership}
                  provinces={provinces}
                  historyPowers={historyPowers}
                  occupiedProvinces={
                    new Set([
                      ...Object.keys(unitsByProv),
                      ...Object.keys(controllableBuildHomes),
                    ])
                  }
                  getProvincePoint={getProvincePoint}
                  describePiece={describePiece}
                />
              )}
          </g>
        </svg>

        {/* Desktop: zoom & fit-map card (top-left or top-right). Phones use touch buttons. */}
        <MapCameraControls
          compact={compact}
          cameraPosition={props.cameraPosition}
          leftSidebarCollapsed={props.leftSidebarCollapsed}
          rightSidebarCollapsed={props.rightSidebarCollapsed}
          onToggleLeftSidebar={props.onToggleLeftSidebar}
          onToggleRightSidebar={props.onToggleRightSidebar}
          onCompactZoomIn={() => scaleZoom(1.5)}
          onCompactZoomOut={() => scaleZoom(1 / 1.5)}
          onDesktopZoomIn={() => stepZoom(0.4)}
          onDesktopZoomOut={() => stepZoom(-0.4)}
          onResetCamera={resetCamera}
        />
        <MapFrame />
      </div>
    );
  },
);
