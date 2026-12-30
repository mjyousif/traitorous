import { ChevronDown, ChevronUp } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { MapCropSource } from '../../../types/mapPack';
import { buildCropSource } from '../../../utils/studio/worldCrop/cropSource';
import { loadNaturalEarthBundle } from '../../../utils/studio/worldCrop/naturalEarthLoader';
import {
  buildStarterNodesForPreset,
  findRegionStarterKit,
} from '../../../utils/studio/worldCrop/regionStarterPresets';
import { buildCroppedSilhouette } from '../../../utils/studio/worldCrop/silhouetteGeometry';
import {
  type CroppedSilhouette,
  DEFAULT_BBOX,
  type GeoBBox,
  type NaturalEarthResolution,
  REGION_PRESETS,
  type SilhouetteNode,
} from '../../../utils/studio/worldCrop/types';
import { useConfirm } from '../../modal/ConfirmModal';
import { Button } from '../../ui/Button';
import {
  type ReferenceUnderlays,
  SilhouetteAuthorCanvas,
  type SilhouetteAuthorTool,
} from './SilhouetteAuthorCanvas';
import { useNaturalEarthData } from './useNaturalEarthData';
import { useWorldCropAuthoring } from './useWorldCropAuthoring';
import { WorldCropInspector } from './WorldCropInspector';
import styles from './WorldCropWorkspace.module.css';
import {
  type WorldInteractionMode,
  WorldSelectorCanvas,
} from './WorldSelectorCanvas';

export interface WorldCropHandoffPayload {
  silhouette: CroppedSilhouette;
  nodes: SilhouetteNode[];
  crop: MapCropSource;
}

export interface WorldCropWorkspaceProps {
  phase: 'select' | 'author';
  isCompact?: boolean;
  onPhaseChange: (next: 'select' | 'author') => void;
  onSilhouetteReadyChange: (ready: boolean) => void;
  triggerToast: (msg: string) => void;
  onHandoffToStudio: (
    payload: WorldCropHandoffPayload,
    event: React.MouseEvent,
  ) => void;
}

/**
 * The first two steps of making a map: crop a region of the world, then place provinces on its
 * coastline. The rest of Studio opens once these are handed over.
 */
export function WorldCropWorkspace({
  phase,
  isCompact = false,
  onPhaseChange: setPhase,
  onSilhouetteReadyChange,
  triggerToast,
  onHandoffToStudio,
}: WorldCropWorkspaceProps) {
  const { confirm, confirmModal } = useConfirm();
  const [interactionMode, setInteractionMode] =
    useState<WorldInteractionMode>('pan');
  const [resolution, setResolution] = useState<NaturalEarthResolution>('50m');
  const [bbox, setBBox] = useState<GeoBBox>(DEFAULT_BBOX);
  const [useStarterKit, setUseStarterKit] = useState(true);
  const [maxVertices, setMaxVertices] = useState(3600);
  const [silhouette, setSilhouette] = useState<CroppedSilhouette | null>(null);

  const [tool, setTool] = useState<SilhouetteAuthorTool>('place-node');
  const [underlays, setUnderlays] = useState<ReferenceUnderlays>({
    rivers: true,
    borders: true,
    admin1: true,
    glaciated: false,
    voronoi: false,
  });
  const [mobileCollapsed, setMobileCollapsed] = useState(false);
  const [generating, setGenerating] = useState(false);

  // Keep the full-Earth selector on fast, honest 1:50m preview geometry;
  // coastline resolution (1:110m / 1:50m / 1:10m) is switched live in author stage.
  const previewData = useNaturalEarthData({
    resolution: '50m',
    loadRivers: false,
    loadBorders: false,
    loadAdmin1: false,
    loadGlaciated: false,
  });

  const authorData = useNaturalEarthData({
    enabled: phase === 'author' && Boolean(silhouette),
    resolution,
    loadRivers: phase === 'author' && underlays.rivers,
    loadBorders: phase === 'author' && underlays.borders,
    loadAdmin1: phase === 'author' && underlays.admin1,
    loadGlaciated: phase === 'author' && underlays.glaciated,
  });

  // Pure derivation so React StrictMode double-renders never drop late-arriving
  // lakes, borders, rivers, admin1, or impassable hints, and switching resolution
  // updates the cropped silhouette live without clearing placed nodes.
  const activeSilhouette = useMemo(() => {
    if (phase !== 'author' || !silhouette || !authorData.land) {
      return silhouette;
    }
    return buildCroppedSilhouette({
      bbox: silhouette.bbox,
      projection: 'equirectangular',
      resolution,
      landData: authorData.land,
      lakesData: authorData.lakes,
      riversData: authorData.rivers,
      bordersData: authorData.borders,
      admin1Data: authorData.admin1,
      glaciatedData: authorData.glaciated,
      viewBox: silhouette.viewBox,
      maxVertices,
    });
  }, [
    phase,
    silhouette,
    resolution,
    authorData.land,
    authorData.lakes,
    authorData.rivers,
    authorData.borders,
    authorData.admin1,
    authorData.glaciated,
    maxVertices,
  ]);

  const hasActiveSilhouette = Boolean(activeSilhouette);
  useEffect(() => {
    onSilhouetteReadyChange(hasActiveSilhouette);
  }, [hasActiveSilhouette, onSilhouetteReadyChange]);

  const authoring = useWorldCropAuthoring(activeSilhouette, triggerToast);

  const handleGenerateSilhouette = async (
    quickStartEvent?: React.MouseEvent,
  ) => {
    if (bbox.maxLon <= bbox.minLon || bbox.maxLat <= bbox.minLat) {
      triggerToast('Bounding box max values must exceed min values.');
      return;
    }
    if (!quickStartEvent && authoring.nodes.length > 0) {
      const ok = await confirm({
        title: 'Replace Current Silhouette?',
        message: `Generating a new silhouette will replace your ${authoring.nodes.length} placed node(s).`,
        confirmLabel: 'Replace',
      });
      if (!ok) return;
    }
    setGenerating(true);
    try {
      const bundle = await loadNaturalEarthBundle(resolution, {
        loadRivers: underlays.rivers,
        loadBorders: underlays.borders,
        loadAdmin1: underlays.admin1,
        loadGlaciated: underlays.glaciated,
      });
      const built = buildCroppedSilhouette({
        bbox,
        projection: 'equirectangular',
        resolution,
        landData: bundle.land,
        lakesData: bundle.lakes,
        riversData: bundle.rivers,
        bordersData: bundle.borders,
        admin1Data: bundle.admin1,
        glaciatedData: bundle.glaciated,
        maxVertices,
      });
      const matchedPreset = REGION_PRESETS.find(
        (p) =>
          p.bbox.minLon === bbox.minLon &&
          p.bbox.minLat === bbox.minLat &&
          p.bbox.maxLon === bbox.maxLon &&
          p.bbox.maxLat === bbox.maxLat,
      );
      const starterKit =
        useStarterKit && matchedPreset
          ? findRegionStarterKit(matchedPreset.id)
          : undefined;
      const starterNodes =
        starterKit && matchedPreset
          ? buildStarterNodesForPreset(matchedPreset.id, built)
          : [];

      setSilhouette(built);
      if (starterNodes.length > 0 && starterKit && matchedPreset) {
        authoring.replaceNodes(starterNodes);
        if (quickStartEvent) {
          onHandoffToStudio(
            {
              silhouette: built,
              nodes: starterNodes,
              crop: buildCropSource(built, maxVertices, underlays),
            },
            quickStartEvent,
          );
          return;
        }
        setPhase('author');
        triggerToast(
          `Loaded ${matchedPreset.label} starter (${starterNodes.length} provinces, ${starterKit.powers.length} nations). Click Continue to Studio or edit nodes.`,
        );
      } else {
        authoring.resetAuthoring();
        setPhase('author');
        triggerToast(
          `Generated ${built.vertexCount}-vertex coastline silhouette (${built.landPolygons.length} land polygons).`,
        );
      }
    } catch (err) {
      triggerToast(
        err instanceof Error
          ? err.message
          : 'Failed to load vector data for selected resolution.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const selectedNode =
    authoring.nodes.find((n) => n.id === authoring.selectedNodeId) ?? null;

  return (
    <div className={styles.workspace} data-testid="world-crop-workspace">
      {phase === 'select' || !activeSilhouette ? (
        <WorldSelectorCanvas
          landData={previewData.land}
          lakesData={previewData.lakes}
          resolution="50m"
          isCompact={isCompact}
          loading={previewData.loading || generating}
          error={previewData.error}
          interactionMode={interactionMode}
          bbox={bbox}
          onChangeBBox={setBBox}
        />
      ) : (
        <SilhouetteAuthorCanvas
          silhouette={activeSilhouette}
          nodes={authoring.nodes}
          tool={tool}
          isCompact={isCompact}
          selectedNodeId={authoring.selectedNodeId}
          underlays={underlays}
          onSelectNode={authoring.setSelectedNodeId}
          onPlaceNode={authoring.handlePlaceNode}
          onMoveNode={authoring.handleMoveNode}
          onDeleteNode={authoring.handleDeleteNode}
        />
      )}

      <aside
        className={styles.inspectorSidebar}
        data-collapsed={mobileCollapsed}
      >
        <div className={styles.inspectorHeader}>
          <span>
            {phase === 'select' ? 'World Map Preview' : 'Silhouette Authoring'}
          </span>
          <Button
            size="sm"
            variant="ghost"
            className={styles.mobileToggle}
            onClick={() => setMobileCollapsed((v) => !v)}
          >
            {mobileCollapsed ? (
              <ChevronUp size={14} />
            ) : (
              <ChevronDown size={14} />
            )}
          </Button>
        </div>

        {!mobileCollapsed && (
          <WorldCropInspector
            phase={phase}
            interactionMode={interactionMode}
            onChangeInteractionMode={setInteractionMode}
            resolution={resolution}
            onChangeResolution={setResolution}
            bbox={bbox}
            onChangeBBox={setBBox}
            useStarterKit={useStarterKit}
            onChangeUseStarterKit={setUseStarterKit}
            maxVertices={maxVertices}
            onChangeMaxVertices={setMaxVertices}
            canGenerate={Boolean(previewData.land) && !generating}
            loading={previewData.loading || generating}
            authorLoading={authorData.loading}
            onGenerateSilhouette={() => void handleGenerateSilhouette()}
            onQuickStartPreset={(event) => void handleGenerateSilhouette(event)}
            canReturnToSilhouette={Boolean(activeSilhouette)}
            onReturnToSilhouette={() => setPhase('author')}
            canUndo={authoring.canUndo}
            canRedo={authoring.canRedo}
            onUndo={authoring.undo}
            onRedo={authoring.redo}
            silhouette={activeSilhouette}
            tool={tool}
            onChangeTool={(next) => {
              setTool(next);
            }}
            underlays={underlays}
            onToggleUnderlay={(key) =>
              setUnderlays((prev) => ({ ...prev, [key]: !prev[key] }))
            }
            onAcceptImpassableHints={authoring.handleAcceptImpassableHints}
            nodes={authoring.nodes}
            selectedNode={selectedNode}
            onUpdateNodeType={authoring.handleUpdateNodeType}
            onToggleSupplyCenter={authoring.handleToggleSupplyCenter}
            onRenameNode={authoring.handleRenameNode}
            onDeleteNode={authoring.handleDeleteNode}
            onBackToWorldMap={() => setPhase('select')}
            onDownloadJson={authoring.handleExportJson}
            onDownloadSvg={authoring.handleExportSvg}
            onCopyJson={authoring.handleCopyJson}
            canSendToStudio={
              // Lines still loading would be missing from the borders.
              Boolean(activeSilhouette) &&
              authoring.nodes.length >= 2 &&
              !authorData.loading &&
              Boolean(authorData.land)
            }
            onSendToStudio={
              activeSilhouette
                ? (event) =>
                    onHandoffToStudio(
                      {
                        silhouette: activeSilhouette,
                        nodes: authoring.nodes,
                        crop: buildCropSource(
                          activeSilhouette,
                          maxVertices,
                          underlays,
                        ),
                      },
                      event,
                    )
                : undefined
            }
          />
        )}
      </aside>
      {confirmModal}
    </div>
  );
}
