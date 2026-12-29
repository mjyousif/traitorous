import type React from 'react';
import { useImperativeHandle, useMemo, useRef } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power } from '../../../types/diplomacy';
import type { HistoryActionType } from '../../../utils/historyHelpers';
import { disbandsSettled } from '../../../utils/orderHelpers';
import type { GameMapHandle, GameMapProps } from '../../GameMap';
import type { OrderLayerContext } from '../layers/orders/orderLayerContext';
import type { UnitLayerContext } from '../layers/units/unitLayerContext';
import { useBuildHomes, useOpenBuildHomes } from './useBuildHomes';
import { isWebKitStageBrowser, overscanViewBoxString } from './useCameraStage';
import { useCloseView } from './useCloseView';
import { useDirectEditClicks } from './useDirectEditClicks';
import { useKeepSelectionInView, useMapCamera } from './useMapCamera';
import { useMapGestures } from './useMapGestures';
import { resolveMapHudDismiss, useMapHudEscape } from './useMapHudEscape';
import { useMapInteraction } from './useMapInteraction';
import { useMapSelection } from './useMapSelection';
import { useOrderOverlay } from './useOrderOverlay';
import { usePieceGeometry } from './usePieceGeometry';
import { useTerritoryShiftPatterns } from './useTerritoryShiftPatterns';
import { useTouchHitRadius } from './useTouchHitRadius';
import { useUnitMenuPlacement } from './useUnitMenuPlacement';

/**
 * The map's view model: every hook GameMap uses, wired together in one place, with the
 * props' defaults applied. GameMap only lays out what this returns.
 */
const NO_HISTORY_POWERS: readonly Power[] = [];
const NO_HISTORY_ACTIONS: readonly HistoryActionType[] = [];

export function useGameMap(
  {
    provinces,
    units,
    orders,
    ownership,
    activePower,
    sandboxMode,
    commandAllPowers = false,
    showAllMoves,
    directEditActive = false,
    directEdit,
    selectedUnitId,
    suppressUnitMenu = false,
    hoveredUnitId,
    highlightedProvinces,
    issues,
    simulationResult,
    showSimulationOverlay,
    phase = 'Movement',
    season = 'Spring',
    builds = null,
    retreats = null,
    unitOptions = null,
    onSelectUnit,
    onHoverUnit,
    onUpdateOrder,
    onClearSimulationOverlay,
    onAdjudicateTurn,
    overlay,
    onZoomChange,
    scrollAction,
    pieceStyle,
    unitMark,
    compact = false,
    onDockedBarChange,
    historyView = false,
    historyPowers = NO_HISTORY_POWERS,
    historyActions = NO_HISTORY_ACTIONS,
    suggestion = null,
  }: GameMapProps,
  ref: React.ForwardedRef<GameMapHandle>,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<HTMLDivElement | null>(null);
  const cameraStageRef = useRef<HTMLDivElement | null>(null);
  const cameraGroupRef = useRef<SVGGElement | null>(null);
  const { manifest, viewBoxString } = useMapPack();
  const useGpuStage = isWebKitStageBrowser();
  const svgViewBox = useGpuStage
    ? overscanViewBoxString(manifest.viewBox)
    : viewBoxString;

  const isAdjustmentPhase = phase === 'Adjustments' || season === 'Winter';
  const isRetreatPhase = phase === 'Retreats';

  const historyDislodgedIds = useMemo<ReadonlySet<string> | undefined>(() => {
    if (!historyView || !(showSimulationOverlay || sandboxMode)) {
      return undefined;
    }
    const resolutions = simulationResult?.resolutions;
    if (!resolutions) return undefined;
    const ids = new Set<string>();
    for (const [id, res] of Object.entries(resolutions)) {
      if (res.dislodged) ids.add(id);
    }
    return ids.size > 0 ? ids : undefined;
  }, [historyView, showSimulationOverlay, sandboxMode, simulationResult]);

  const {
    unitsByProv,
    dislodgedByProv,
    unitsById,
    arrowScale,
    getProvincePoint,
    describePiece,
    getUnitPoint,
    startPoint,
  } = usePieceGeometry({
    units,
    provinces,
    pieceStyle,
    activePower,
    builds: isAdjustmentPhase ? builds : null,
    dislodgedIds: historyDislodgedIds,
  });

  const camera = useMapCamera({
    svgRef,
    cameraStageRef,
    cameraGroupRef,
    compact,
    activePower,
    startPoint,
    onZoomChange,
    scrollAction,
    // The floating menu sits in screen space, so it follows every write (always after render).
    onCameraSync: () => {
      menuPlacement.syncFloatingMenu();
      closeView.followCamera();
    },
  });
  const closeView = useCloseView(camera);
  const {
    cameraRef,
    bakedCameraRef,
    touchPxPerUnit,
    scheduleCameraSync,
    scaleZoom,
    zoomLimit,
    resetCamera,
  } = camera;
  const gestures = useMapGestures(svgRef, camera);
  const { dragMovedRef } = gestures;

  const selection = useMapSelection({
    selectedUnitId,
    orders,
    unitsById,
    provinces,
    retreats,
    unitOptions,
    activePower,
    sandboxMode,
    commandAllPowers,
    directEditActive,
    historyView,
    isAdjustmentPhase,
    isRetreatPhase,
    suggestPowers: suggestion?.editablePowers ?? null,
  });
  const {
    selectedBuildOrder,
    selectedBuildProv,
    selectedUnit,
    selectedUnitOptions,
    canEditAnyPower,
    canControl,
    controlPower,
    reachableList,
    reachableMap,
  } = selection;

  const orderOverlay = useOrderOverlay({
    units,
    orders,
    provinces,
    issues,
    unitsByProv,
    activePower,
    canEditAnyPower,
    showAllMoves,
    historyView,
    historyPowers,
    historyActions:
      phase === 'Movement' || isAdjustmentPhase
        ? historyActions
        : NO_HISTORY_ACTIONS,
    isRetreatPhase,
    isAdjustmentPhase,
    getUnitPoint,
    getProvincePoint,
    arrowScale,
    visibleUnitIds: suggestion?.unitIds ?? null,
    resolutions:
      showSimulationOverlay || sandboxMode
        ? simulationResult?.resolutions
        : null,
  });
  const { issuesByUnit, isUnitOrderVisible, supportCountByUnitId } =
    orderOverlay;

  const controllableBuildHomes = useBuildHomes({
    orders,
    builds,
    activePower,
    canEditAnyPower,
    historyView,
    historyPowers,
    historyActions,
    isAdjustmentPhase,
    phase,
    suggestPowers: suggestion?.editablePowers ?? null,
  });

  const openBuildHomes = useOpenBuildHomes(controllableBuildHomes, orders);
  const selectedDisbandsSettled =
    !selectedUnit || disbandsSettled(selectedUnit.power, builds, orders);

  const touchHitRadius = useTouchHitRadius({
    compact,
    units,
    controllableBuildHomes,
    getUnitPoint,
    getProvincePoint,
    touchPxPerUnit,
    pickingTarget: selectedUnit !== null && !isAdjustmentPhase,
  });

  const interaction = useMapInteraction({
    provinces,
    units,
    builds,
    selectedUnitId,
    selectedOrder: selectedUnitId ? orders[selectedUnitId] : undefined,
    onSelectUnit,
    onUpdateOrder,
    isAdjustmentPhase,
    isRetreatPhase,
    unitsByProv,
    dislodgedByProv,
    controllableBuildHomes,
    selection,
    gestures,
  });
  const {
    interactionMode,
    pendingAuxOrigin,
    pendingCoastChoice,
    hoveredProv,
    clearSelection,
    handleSelectUnitOnMap,
    commitMoveOrRetreatOrder,
  } = interaction;

  useImperativeHandle(
    ref,
    () => ({
      scaleZoom,
      resetCamera,
      getZoom: () => cameraRef.current.zoom,
    }),
    [scaleZoom, resetCamera],
  );

  const {
    directEditCoastChoice,
    setDirectEditCoastChoice,
    inspectedProvince,
    inspectedUnit,
    relocatingUnit,
    handleDirectEditSelectUnit,
    handleDirectEditClickProvince,
  } = useDirectEditClicks({
    directEditActive,
    directEdit,
    provinces,
    unitsByProv,
    unitsById,
    dragMovedRef,
    onSelectUnit,
  });

  const menuPlacement = useUnitMenuPlacement({
    compact,
    containerRef,
    cameraRef,
    scheduleCameraSync,
    selectedUnitId,
    selectedUnit: directEditActive ? inspectedUnit : selectedUnit,
    selectedBuildProv,
    suppressUnitMenu,
    inspectedProvince,
    reachableList,
    pendingCoastChoice: directEditActive
      ? directEditCoastChoice
      : pendingCoastChoice,
    getUnitPoint,
    getProvincePoint,
    onDockedBarChange,
  });
  const { dockRef, showBuildMenu, showUnitMenu } = menuPlacement;

  useMapHudEscape(
    resolveMapHudDismiss({
      directEditActive,
      hasDirectEditCoastChoice: Boolean(directEdit && directEditCoastChoice),
      onCancelDirectEditCoast: () => setDirectEditCoastChoice(null),
      hasCoastChoice: Boolean(selectedUnit && pendingCoastChoice),
      onCancelCoast: interaction.cancelCoastChoice,
      hasUnitOrBuildMenu: showBuildMenu || showUnitMenu,
      onClearSelection: clearSelection,
    }),
  );

  useKeepSelectionInView(camera, {
    svgRef,
    containerRef,
    compact,
    anchor: selectedUnit
      ? getUnitPoint(selectedUnit)
      : selectedBuildProv
        ? getProvincePoint(selectedBuildProv)
        : null,
    selectedUnitId,
    selectedBuildProv,
  });

  const orderLayerContext: OrderLayerContext = {
    orders,
    provinces,
    isUnitOrderVisible,
    issuesByUnit,
    supportCountByUnitId,
    moveMidpointsByOrigin: orderOverlay.moveMidpointsByOrigin,
    getUnitPoint,
    getProvincePoint,
    describePiece,
    pieceStyle,
    unitMark,
    arrowScale,
    selectedUnitId,
    hoveredUnitId,
    historyView,
    showSimulationOverlay,
    sandboxMode,
    simulationResult,
  };

  const displayOwnership =
    historyView && phase === 'Admin' && simulationResult?.new_ownership
      ? simulationResult.new_ownership
      : ownership;

  const { territoryPatterns, territoryPatternByProv } =
    useTerritoryShiftPatterns({
      historyView,
      phase,
      ownership,
      simulationResult,
      provinces,
      historyPowers,
    });

  const unitLayerContext: UnitLayerContext = {
    orders,
    provinces,
    ownership: displayOwnership,
    unitsByProv,
    controlPower,
    canEditAnyPower,
    canControl,
    activePower,
    selectedUnit,
    interactionMode,
    hoveredUnitId: relocatingUnit ? null : hoveredUnitId,
    isUnitOrderVisible,
    issuesByUnit,
    supportCountByUnitId,
    showSimulationOverlay,
    sandboxMode,
    simulationResult,
    phase,
    pieceStyle,
    unitMark,
    getUnitPoint,
    describePiece,
    touchHitRadius,
    handleSelectUnitOnMap:
      directEditActive && directEdit
        ? handleDirectEditSelectUnit
        : handleSelectUnitOnMap,
    onHoverUnit: relocatingUnit ? () => {} : onHoverUnit,
  };

  return {
    provinces,
    units,
    orders,
    ownership,
    displayOwnership,
    territoryPatterns,
    territoryPatternByProv,
    activePower,
    sandboxMode,
    directEditActive,
    directEdit,
    phase,
    selectedUnitId,
    hoveredUnitId,
    highlightedProvinces,
    simulationResult,
    showSimulationOverlay,
    onSelectUnit,
    onHoverUnit,
    onUpdateOrder,
    onClearSimulationOverlay,
    onAdjudicateTurn,
    overlay,
    pieceStyle,
    unitMark,
    compact,
    historyView,
    historyPowers,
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
    cameraRef,
    bakedCameraRef,
    squaresInView: closeView.squares,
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
    issuesByProvince: orderOverlay.issuesByProvince,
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
    inspectedUnit,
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
  };
}
