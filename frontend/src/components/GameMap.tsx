import { forwardRef, startTransition, useEffect, useState } from 'react';
import { useMapPack } from '../map/mapPackStore';
import { getActiveOrderButton } from '../utils/orderHelpers';
import styles from './GameMap.module.css';
import { PieceLiftFilter } from './MapPiece';
import { MapFrame, useMapDesk } from './map/desk/MapDesk';
import type { GameMapHandle, GameMapProps } from './map/gameMapTypes';
import { useCloseUps } from './map/hooks/useCloseUps';
import { useGameMap } from './map/hooks/useGameMap';
import { useLandPaint } from './map/hooks/useLandPaint';
import { BuildMenu } from './map/hud/BuildMenu';
import { CoastPicker } from './map/hud/CoastPicker';
import { MapCameraControls } from './map/hud/MapCameraControls';
import { UnitMenu } from './map/hud/UnitMenu';
import { AdminOwnershipChangesLayer } from './map/layers/AdminOwnershipChangesLayer';
import { BuildTokensLayer } from './map/layers/BuildTokensLayer';
import { LandBordersLayer } from './map/layers/LandBordersLayer';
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
import { TerritoryWashLayer } from './map/layers/TerritoryWashLayer';
import { UnitsLayer } from './map/layers/UnitsLayer';

export type {
  DirectEditMapHandlers,
  GameMapHandle,
  GameMapProps,
  SuggestionMapMode,
} from './map/gameMapTypes';

/** How much bigger one press of a zoom button makes the map, on a desktop and a phone alike. */
const ZOOM_BUTTON_FACTOR = 1.5;

export const GameMap = forwardRef<GameMapHandle, GameMapProps>(
  function GameMap(props, ref) {
    const { centerX, centerY, provinceGeometry, layout } = useMapPack();
    const {
      provinces,
      units,
      orders,
      ownership,
      displayOwnership,
      territoryPatterns,
      territoryPatternByProv,
      activePower,
      directEditActive,
      directEdit,
      phase,
      selectedUnitId,
      hoveredUnitId,
      highlightedProvinces,
      simulationResult,
      onSelectUnit,
      onHoverUnit,
      onUpdateOrder,
      overlay,
      pieceStyle,
      unitMark,
      compact,
      historyView,
      historyPowers = [],
      unitsByProv,
      containerRef,
      svgRef,
      cameraStageRef,
      cameraGroupRef,
      useGpuStage,
      svgViewBox,
      isAdjustmentPhase,
      isRetreatPhase,
      getProvincePoint,
      describePiece,
      bakedCameraRef,
      squaresInView,
      scaleZoom,
      zoomLimit,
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
    const painted = useLandPaint(
      provinces,
      displayOwnership,
      isAdjustmentPhase ? 'Winter' : (props.season ?? 'Spring'),
    );
    const closeUps = useCloseUps(painted, squaresInView);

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
        <div
          ref={svgRef}
          className={styles.mapCameraViewport}
          data-map-relocating={relocatingUnit ? 'true' : undefined}
          {...gestures.pointerHandlers}
        >
          <div
            ref={useGpuStage ? cameraStageRef : undefined}
            className={
              useGpuStage ? styles.cameraStage : styles.europeSvgCanvas
            }
          >
            <svg viewBox={svgViewBox} className={styles.europeSvgCanvas}>
              <defs>
                <StaticDefsLayer />
                <PieceLiftFilter />
                <TerritoryShiftPatternDefs patterns={territoryPatterns} />
              </defs>

              <g
                ref={cameraGroupRef}
                data-testid="map-camera-group"
                className={useGpuStage ? undefined : styles.cameraSceneGroup}
                transform={`translate(${bakedCameraRef.current.x}, ${bakedCameraRef.current.y}) scale(${bakedCameraRef.current.zoom})`}
                style={{ transformOrigin: `${centerX}px ${centerY}px` }}
              >
                {/* 1. AUTHENTIC OCEAN & EUROPEAN CONTINENT SILHOUETTE BACKDROP */}
                <StaticBackgroundLayer painted={painted} closeUps={closeUps} />
                <TerritoryWashLayer
                  provinces={provinces}
                  ownership={displayOwnership}
                />

                {/* 2. INTERACTIVE PROVINCE POLYGONS (Sea, Land, Coastal & Split Coasts) */}
                <ProvincesLayer
                  provinces={provinces}
                  ownership={displayOwnership}
                  paintedOwners={painted.shown?.owners}
                  awaitsPicture={painted.waiting && !directEditActive}
                  tintsLeave={painted.tintsLeave}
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
                <LandBordersLayer owners={painted.owners} />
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
                {layersReady && (
                  <UnitsLayer units={units} ctx={unitLayerContext} />
                )}

                {/* 7A. PAST TURN OUTCOME LABELS (over the pieces, clear of each other) */}
                {historyView && (
                  <OrderOutcomeLabelsLayer
                    units={units}
                    ctx={orderLayerContext}
                  />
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
          </div>
        </div>

        {/* Desktop: zoom & fit-map card (top-left or top-right). Phones use touch buttons. */}
        <MapCameraControls
          compact={compact}
          cameraPosition={props.cameraPosition}
          leftSidebarCollapsed={props.leftSidebarCollapsed}
          rightSidebarCollapsed={props.rightSidebarCollapsed}
          onToggleLeftSidebar={props.onToggleLeftSidebar}
          onToggleRightSidebar={props.onToggleRightSidebar}
          zoomLimit={zoomLimit}
          onZoomIn={() => scaleZoom(ZOOM_BUTTON_FACTOR)}
          onZoomOut={() => scaleZoom(1 / ZOOM_BUTTON_FACTOR)}
          onResetCamera={resetCamera}
        />
        <MapFrame />
      </div>
    );
  },
);
