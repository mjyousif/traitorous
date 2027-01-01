import { Eye, Layers, Palette, Pencil, ShieldCheck, Users } from 'lucide-react';
import {
  type CSSProperties,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { AuthUser } from '../../types/diplomacy';
import type { Point } from '../../types/mapPack';
import { cx } from '../../utils/cx';
import type { DisplayPrefs } from '../../utils/displayPrefs';
import { DEFAULT_SIDEBAR_WIDTH } from '../../utils/sidebarWidth';
import { applyDrawnProvinceToDraft } from '../../utils/studio/applyDrawnProvince';
import { fillOceanSeaProvince } from '../../utils/studio/fillOceanSeaProvince';
import { traceMagicWandRing } from '../../utils/studio/magicWandProvince';
import {
  resolveStudioMapPalette,
  STUDIO_MAP_LOOK_OPTIONS,
} from '../../utils/studio/studioMapPalette';
import type { RasterImageBuffer } from '../../utils/studio/traceImageCoastline';
import type {
  StudioLayerVisibility,
  StudioStage,
  StudioTool,
  StudioWorkspaceMode,
} from '../../utils/studio/studioTypes';
import { useConfirm } from '../modal/ConfirmModal';
import { Button } from '../ui/Button';
import { IconSelectDropdown } from '../ui/IconSelectDropdown';
import { SidebarResizeHandle } from '../ui/SidebarResizeHandle';
import {
  findErasableIslandKeyAtPoint,
  useAutoCoastlineLod,
} from './hooks/useAutoCoastlineLod';
import { useMagneticBorderDraw } from './hooks/useMagneticBorderDraw';
import {
  type MagneticStrokeHandlers,
  useStudioCanvas,
} from './hooks/useStudioCanvas';
import { useStudioDocument } from './hooks/useStudioDocument';
import { useStudioHeaderBridge } from './hooks/useStudioHeaderBridge';
import styles from './MapStudioPage.module.css';
import { StudioCanvas } from './StudioCanvas';
import {
  STUDIO_STAGE_DESCRIPTIONS,
  STUDIO_STAGE_OPTIONS,
  type StudioHeaderState,
  type StudioToolbarStep,
} from './studioHeaderTypes';
import { StudioLibraryModal } from './StudioLibraryModal';
import { StudioLivePreview } from './StudioLivePreview';
import {
  StudioNextStepButton,
  StudioRightSidebar,
} from './StudioRightSidebar';
import { StudioStageInspector } from './StudioStageInspector';
import type { WorldCropHandoffPayload } from './worldCrop/WorldCropWorkspace';

const WorldCropWorkspace = lazy(() =>
  import('./worldCrop/WorldCropWorkspace').then((m) => ({
    default: m.WorldCropWorkspace,
  })),
);

export interface MapStudioPageProps {
  initialMapId?: string | null;
  authUser: AuthUser | null;
  isCompact?: boolean;
  displayPrefs?: Pick<
    DisplayPrefs,
    'cameraPosition' | 'scrollAction' | 'theme' | 'mapLook' | 'unitMark'
  >;
  rightSidebarCollapsed?: boolean;
  setRightSidebarCollapsed?: (next: boolean) => void;
  rightSidebarWidth?: number;
  setRightSidebarWidth?: (next: number) => void;
  layoutShifting?: boolean;
  onHeaderStateChange?: (state: StudioHeaderState | null) => void;
  onOpenAuth: (reason?: string, tab?: 'signin' | 'signup') => void;
  onPlaytestMap: (mapId: string) => Promise<void>;
  onHostWithMap: (mapId: string) => void;
  onMapIdChange?: (mapId: string | null) => void;
  triggerToast: (msg: string) => void;
}

const STAGE_ICONS: Record<StudioStage, typeof Layers> = {
  provinces: Layers,
  cartography: Palette,
  nations: Users,
  publish: ShieldCheck,
};

export function MapStudioPage({
  initialMapId,
  authUser,
  isCompact = false,
  displayPrefs,
  rightSidebarCollapsed: controlledCollapsed,
  setRightSidebarCollapsed: setControlledCollapsed,
  rightSidebarWidth: controlledWidth,
  setRightSidebarWidth: setControlledWidth,
  layoutShifting = false,
  onHeaderStateChange,
  onOpenAuth,
  onPlaytestMap,
  onHostWithMap,
  onMapIdChange,
  triggerToast,
}: MapStudioPageProps) {
  const [requestedMode, setWorkspaceMode] = useState<StudioWorkspaceMode>(
    initialMapId ? 'manual' : 'world-crop',
  );
  const [worldCropMounted, setWorldCropMounted] = useState(!initialMapId);
  const [stage, setStage] = useState<StudioStage>('provinces');
  const [tool, setTool] = useState<StudioTool>('select');
  const [selectedProvinceId, setSelectedProvinceId] = useState<string | null>(
    null,
  );
  const [highlightedProvinceIds, setHighlightedProvinceIds] = useState<
    string[]
  >([]);
  const [previewMode, setPreviewMode] = useState(false);
  const [hideSmallIslands, setHideSmallIslands] = useState(false);
  const [erasedIslandKeys, setErasedIslandKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [referenceImageUrl, setReferenceImageUrl] = useState<string | null>(
    null,
  );
  const [referenceRaster, setReferenceRaster] =
    useState<RasterImageBuffer | null>(null);
  const [showReferenceImage, setShowReferenceImage] = useState(true);

  useEffect(() => {
    return () => {
      if (referenceImageUrl) URL.revokeObjectURL(referenceImageUrl);
    };
  }, [referenceImageUrl]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [mobileInspectorCollapsed, setMobileInspectorCollapsed] =
    useState(false);
  const [localCollapsed, setLocalCollapsed] = useState(false);
  const [localWidth, setLocalWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const [resizing, setResizing] = useState(false);
  const [canvasZoom, setCanvasZoom] = useState(1);
  const [layers, setLayers] = useState<StudioLayerVisibility>({
    graph: true,
    borders: true,
    art: true,
    markers: true,
    labels: true,
  });
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const { confirm, confirmModal } = useConfirm();
  const magneticStrokeRef = useRef<MagneticStrokeHandlers | null>(null);
  const clientToBoardRef = useRef<
    ((clientX: number, clientY: number) => Point) | null
  >(null);

  const rightCollapsed = controlledCollapsed ?? localCollapsed;
  const setRightCollapsed = setControlledCollapsed ?? setLocalCollapsed;
  const rightWidth = controlledWidth ?? localWidth;
  const setRightWidth = setControlledWidth ?? setLocalWidth;
  const cameraPosition =
    !displayPrefs?.cameraPosition || displayPrefs.cameraPosition === 'hidden'
      ? 'top-left'
      : displayPrefs.cameraPosition;
  const scrollAction = displayPrefs?.scrollAction ?? 'auto';
  const [previewLook, setPreviewLook] = useState<string | null>(null);
  const activeLookId =
    previewLook ??
    displayPrefs?.mapLook ??
    (displayPrefs?.theme === '1901'
      ? 'lamplit'
      : displayPrefs?.theme === 'aero'
        ? 'pearl'
        : 'table');
  const mapPalette = resolveStudioMapPalette(displayPrefs?.theme, activeLookId);

  const selectProvince = (pid: string | null) => {
    setHighlightedProvinceIds([]);
    setSelectedProvinceId(pid);
  };

  const isMagneticTool =
    tool === 'draw-land' ||
    tool === 'draw-sea' ||
    tool === 'draw-impassable' ||
    tool === 'split';

  const doc = useStudioDocument({ initialMapId, onMapIdChange, triggerToast });
  const canvas = useStudioCanvas({
    draft: doc.draft,
    stage,
    tool,
    isMagneticDrawing: stage === 'provinces' && isMagneticTool,
    magneticStrokeRef,
    clientToBoardRef,
    selectedProvinceId,
    onSelectProvince: selectProvince,
    onToggleMultiSelect: (pid: string) => {
      setHighlightedProvinceIds((prev) => {
        const base =
          prev.length > 0
            ? prev
            : selectedProvinceId
              ? [selectedProvinceId]
              : [];
        return base.includes(pid)
          ? base.filter((id) => id !== pid)
          : [...base, pid];
      });
    },
    onCommitDraft: doc.commitDraft,
    triggerToast,
  });
  const hasActiveDraft = doc.hasDocument || doc.loadingMap;
  const workspaceMode = hasActiveDraft ? requestedMode : 'world-crop';
  const coastlineLod = useAutoCoastlineLod({
    draft: doc.draft,
    stage,
    active: workspaceMode !== 'world-crop',
    hideSmallIslands,
    erasedIslandKeys,
  });
  const magnetic = useMagneticBorderDraw({
    draft: coastlineLod.displayDraft,
    stage,
    tool,
    zoom: canvasZoom,
    pointerSvg: canvas.pointerSvg,
    selectedProvinceId,
    onSelectProvince: selectProvince,
    onCommitDraft: doc.commitDraft,
    triggerToast,
  });
  magneticStrokeRef.current = {
    onStart: magnetic.startStroke,
    onMove: magnetic.continueStroke,
    onEnd: magnetic.endStroke,
  };

  const openWorldCrop = () => setWorkspaceMode('world-crop');

  useEffect(() => {
    if (workspaceMode === 'world-crop') setWorldCropMounted(true);
  }, [workspaceMode]);

  const isSignedIn = Boolean(authUser && authUser.id !== 'guest');

  const handleSave = async () => {
    if (!isSignedIn) {
      onOpenAuth('Sign in to save your custom map draft.', 'signin');
      return;
    }
    await doc.saveDraft();
  };

  const handlePlaytest = async () => {
    if (!doc.clientReport.valid) {
      triggerToast(
        doc.clientReport.errors[0]?.message ??
          'Resolve validation errors before playtesting.',
      );
      setStage('publish');
      return;
    }
    if (!isSignedIn) {
      onOpenAuth(
        'Sign in to save your draft map pack before launching a live sandbox playtest.',
        'signin',
      );
      return;
    }
    const saved =
      doc.dirty || doc.draft.isNewUnsaved ? await doc.saveDraft() : doc.draft;
    if (!saved) return;
    await onPlaytestMap(saved.manifest.id);
  };

  const handleSelectStep = (next: StudioToolbarStep) => {
    if (next === 'world-crop') {
      openWorldCrop();
      return;
    }
    setHighlightedProvinceIds([]);
    setWorkspaceMode('manual');
    setStage(next);
  };

  const activeStep: StudioToolbarStep =
    workspaceMode === 'world-crop' ? 'world-crop' : stage;

  useStudioHeaderBridge({
    enabled: workspaceMode === 'manual',
    onHeaderStateChange,
    activeStep,
    hasActiveDraft,
    draftName: doc.draft.manifest.name,
    isPublic: doc.draft.meta.isPublic,
    dirty: doc.dirty,
    loadingMap: doc.loadingMap,
    saving: doc.saving,
    rulesChanged: doc.rulesChanged,
    canUndo: doc.canUndo,
    canRedo: doc.canRedo,
    clientValid: doc.clientReport.valid,
    firstClientError: doc.clientReport.errors[0]?.message,
    onSelectStep: handleSelectStep,
    onUndo: doc.undo,
    onRedo: doc.redo,
    onSave: handleSave,
    onPlaytest: handlePlaytest,
    onOpenLibrary: () => {
      void doc.fetchLibrary();
      setLibraryOpen(true);
    },
    onEscape: () => {
      if (magnetic.anchors.length === 0 && selectedProvinceId) {
        selectProvince(null);
      }
    },
  });

  const handleDelete = async () => {
    const ok = await confirm({
      title: 'Delete Custom Map',
      message: `Permanently delete '${doc.draft.manifest.name}'? This removes the map pack from Studio (maps used by multiplayer matches cannot be deleted).`,
      confirmLabel: 'Delete Map',
    });
    if (ok) {
      if (await doc.deleteCurrentMap()) openWorldCrop();
    }
  };

  const confirmReplaceDraft = async (
    event?: React.MouseEvent,
  ): Promise<boolean> =>
    !doc.dirty ||
    confirm(
      {
        title: 'Discard Unsaved Changes',
        message: `Your unsaved changes to '${doc.draft.manifest.name}' will be lost.`,
        confirmLabel: 'Discard Changes',
      },
      event,
    );

  const showNewDocument = (initialTool: StudioTool = 'select') => {
    setSelectedProvinceId(null);
    setHighlightedProvinceIds([]);
    setTool(initialTool);
    setStage('nations');
    setWorkspaceMode('manual');
  };

  const handleOpenMap = async (mapId: string, event: React.MouseEvent) => {
    if (!(await confirmReplaceDraft(event))) return;
    setLibraryOpen(false);
    showNewDocument('select');
    await doc.loadMapIntoStudio(mapId);
  };

  const handleHandoff = async (
    {
      silhouette,
      crop,
      referenceImageUrl: nextRefUrl,
      referenceRaster: nextRaster,
    }: WorldCropHandoffPayload,
    event: React.MouseEvent,
  ) => {
    if (!(await confirmReplaceDraft(event))) return;
    setReferenceImageUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return nextRefUrl ?? null;
    });
    setReferenceRaster(nextRaster ?? null);
    setShowReferenceImage(Boolean(nextRefUrl));
    const { buildStudioHandoffDraft } = await import(
      '../../utils/studio/worldCrop/studioHandoff'
    );
    const { draft, summary } = buildStudioHandoffDraft(silhouette, [], crop);
    const withOcean = fillOceanSeaProvince(draft);
    doc.openNewDraft(withOcean.ok ? withOcean.draft : draft);
    showNewDocument('select');
    triggerToast(summary);
  };

  const StageIcon = STAGE_ICONS[stage];
  const stageIndex = STUDIO_STAGE_OPTIONS.findIndex((s) => s.value === stage);
  const stageLabel =
    stageIndex >= 0 ? STUDIO_STAGE_OPTIONS[stageIndex].label : 'Provinces';
  const stagePrefix = stageIndex >= 0 ? `Step ${stageIndex + 2}` : undefined;
  const nextStage =
    stageIndex >= 0 && stageIndex < STUDIO_STAGE_OPTIONS.length - 1
      ? STUDIO_STAGE_OPTIONS[stageIndex + 1].value
      : null;
  const workspaceStyle = {
    '--right-sidebar-width': `${rightWidth}px`,
  } as CSSProperties;

  return (
    <div
      className={styles.studioRoot}
      data-testid="map-studio-page"
      data-map-id={doc.draft.manifest.id}
      data-loading={doc.loadingMap}
    >
      {worldCropMounted && (
        <div
          className={cx(
            styles.workspaceBody,
            workspaceMode !== 'world-crop' && styles.workspaceHidden,
          )}
          data-right-collapsed={rightCollapsed ? 'true' : undefined}
          data-resizing={resizing ? 'true' : undefined}
          data-layout-shift={layoutShifting ? 'true' : undefined}
          style={workspaceStyle}
        >
          <Suspense
            fallback={
              <div className={styles.workspaceBody}>Loading World Cropper…</div>
            }
          >
            <WorldCropWorkspace
              active={workspaceMode === 'world-crop'}
              hasActiveDraft={hasActiveDraft}
              compact={isCompact}
              cameraPosition={cameraPosition}
              scrollAction={scrollAction}
              palette={mapPalette}
              rightSidebarCollapsed={rightCollapsed}
              onToggleRightSidebar={() => setRightCollapsed(!rightCollapsed)}
              rightSidebarWidth={rightWidth}
              onChangeRightSidebarWidth={setRightWidth}
              onReturnToDraft={() => {
                setWorkspaceMode('manual');
                setStage('provinces');
              }}
              triggerToast={triggerToast}
              onHandoffToStudio={handleHandoff}
            />
          </Suspense>
        </div>
      )}

      {workspaceMode === 'manual' && (
        <div
          ref={workspaceRef}
          className={styles.workspaceBody}
          data-right-collapsed={rightCollapsed ? 'true' : undefined}
          data-resizing={resizing ? 'true' : undefined}
          data-layout-shift={layoutShifting ? 'true' : undefined}
          style={workspaceStyle}
        >
          {previewMode ? (
            <StudioLivePreview
              draft={coastlineLod.displayDraft}
              liveMapPack={doc.liveMapPack}
              palette={mapPalette}
              compact={isCompact}
              cameraPosition={cameraPosition}
              scrollAction={scrollAction}
              unitMark={displayPrefs?.unitMark}
              rightSidebarCollapsed={rightCollapsed}
              onToggleRightSidebar={() => setRightCollapsed(!rightCollapsed)}
            />
          ) : (
            <StudioCanvas
              draft={coastlineLod.displayDraft}
              liveMapPack={doc.liveMapPack}
              stage={stage}
              tool={tool}
              onChangeTool={setTool}
              straightToggle={magnetic.straightToggle}
              onSetStraight={magnetic.setStraightToggle}
              magnetic={magnetic}
              selectedProvinceId={selectedProvinceId}
              highlightedProvinceIds={highlightedProvinceIds}
              layers={layers}
              onToggleLayer={(key) =>
                setLayers((prev) => ({ ...prev, [key]: !prev[key] }))
              }
              svgRef={canvas.svgRef}
              clientToBoardRef={clientToBoardRef}
              onZoomChange={setCanvasZoom}
              edgeSourceId={canvas.edgeSourceId}
              pointerSvg={canvas.pointerSvg}
              splitPoints={canvas.splitPoints}
              compact={isCompact}
              cameraPosition={cameraPosition}
              scrollAction={scrollAction}
              palette={mapPalette}
              referenceImageUrl={
                stage === 'provinces' && showReferenceImage
                  ? referenceImageUrl
                  : null
              }
              hasReferenceRaster={Boolean(referenceRaster)}
              onMagicWandPreview={(pt, tolerance) => {
                if (!referenceRaster) return null;
                return traceMagicWandRing(
                  referenceRaster,
                  doc.draft.manifest.viewBox,
                  pt,
                  tolerance,
                );
              }}
              onMagicWandCommit={(ring) => {
                const res = applyDrawnProvinceToDraft(
                  coastlineLod.displayDraft,
                  ring,
                  { terrain: 'LAND', overlapMode: 'flush' },
                );
                if (!res.ok) {
                  triggerToast(res.reason);
                  return;
                }
                doc.commitDraft(() => res.draft, {
                  recordUndo: true,
                  syncEdges: true,
                });
                selectProvince(res.provinceId);
                triggerToast(`Created ${res.provinceId} via Magic Wand.`);
              }}
              onEraseIslandAt={(pt) => {
                const polys =
                  coastlineLod.displayDraft.lockedSilhouette?.landPolygons;
                if (!polys) return;
                const key = findErasableIslandKeyAtPoint(polys, pt);
                if (!key) return;
                setErasedIslandKeys((prev) => {
                  if (prev.has(key)) return prev;
                  const next = new Set(prev);
                  next.add(key);
                  return next;
                });
              }}
              rightSidebarCollapsed={rightCollapsed}
              onToggleRightSidebar={() => setRightCollapsed(!rightCollapsed)}
              onSetDrag={canvas.setDrag}
              onSvgPointerDown={canvas.handleSvgPointerDown}
              onNodePointerDown={canvas.handleNodePointerDown}
              onSvgPointerMove={canvas.handleSvgPointerMove}
              onSvgPointerUp={canvas.handleSvgPointerUp}
            />
          )}

          {!isCompact && !rightCollapsed && (
            <SidebarResizeHandle
              side="right"
              width={rightWidth}
              otherOccupiedWidth={0}
              getWorkspaceWidth={() => workspaceRef.current?.clientWidth ?? 0}
              onWidthChange={setRightWidth}
              onResizeStateChange={setResizing}
            />
          )}

          <StudioRightSidebar
            prefix={stagePrefix}
            title={stageLabel}
            description={STUDIO_STAGE_DESCRIPTIONS[stage].map((line) => (
              <span key={line}>{line}</span>
            ))}
            icon={<StageIcon size={13} />}
            collapsed={rightCollapsed}
            onToggleCollapse={() => setRightCollapsed(!rightCollapsed)}
            mobileCollapsed={mobileInspectorCollapsed}
            onToggleMobileCollapse={() =>
              setMobileInspectorCollapsed((v) => !v)
            }
            cameraPosition={cameraPosition}
            compact={isCompact}
            footer={
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  width: '100%',
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1fr) auto',
                    gap: '8px',
                    alignItems: 'center',
                  }}
                >
                  <IconSelectDropdown
                    testId="studio-look-select"
                    value={activeLookId}
                    ariaLabel="Map appearance"
                    options={STUDIO_MAP_LOOK_OPTIONS.map((o) => ({
                      value: o.value,
                      label: o.label,
                    }))}
                    onChange={(val) => {
                      if (val) setPreviewLook(val);
                    }}
                  />
                  <Button
                    size="sm"
                    variant={previewMode ? 'primary' : 'secondary'}
                    data-testid="studio-preview-toggle"
                    aria-pressed={previewMode}
                    onClick={() => setPreviewMode((v) => !v)}
                  >
                    {previewMode ? (
                      <>
                        <Pencil size={13} aria-hidden="true" />
                        Edit
                      </>
                    ) : (
                      <>
                        <Eye size={13} aria-hidden="true" />
                        Preview
                      </>
                    )}
                  </Button>
                </div>
                {nextStage && (
                  <StudioNextStepButton
                    onClick={() => handleSelectStep(nextStage)}
                  />
                )}
              </div>
            }
          >
            <StudioStageInspector
              stage={stage}
              draft={doc.draft}
              liveMapPack={doc.liveMapPack}
              clientReport={doc.clientReport}
              serverReport={doc.serverReport}
              validating={doc.validating}
              publishing={doc.publishing}
              loadingMap={doc.loadingMap}
              isSignedIn={isSignedIn}
              rulesChanged={doc.rulesChanged}
              tool={tool}
              onChangeTool={setTool}
              overlapMode={magnetic.overlapMode}
              onChangeOverlapMode={magnetic.setOverlapMode}
              straightToggle={magnetic.straightToggle}
              onToggleStraight={() => magnetic.setStraightToggle((v) => !v)}
              anchorCount={magnetic.anchors.length}
              onUndoPoint={magnetic.undoPoint}
              onCloseLoop={() => magnetic.closeLoop()}
              onCancelLoop={magnetic.cancelLoop}
              underlays={magnetic.underlays}
              onToggleUnderlay={magnetic.toggleUnderlay}
              layers={layers}
              onToggleLayer={(key) =>
                setLayers((prev) => ({ ...prev, [key]: !prev[key] }))
              }
              hideSmallIslands={hideSmallIslands}
              onToggleHideSmallIslands={() => setHideSmallIslands((v) => !v)}
              hasReferenceImage={Boolean(referenceImageUrl)}
              showReferenceImage={showReferenceImage}
              onToggleReferenceImage={() => setShowReferenceImage((v) => !v)}
              selectedProvinceId={selectedProvinceId}
              onSelectProvince={selectProvince}
              highlightedProvinceIds={highlightedProvinceIds}
              onHighlightProvinces={(ids) => {
                setHighlightedProvinceIds(ids);
                setSelectedProvinceId(ids[0] ?? null);
              }}
              onRemoveProvince={(pid) => {
                const name = doc.draft.nodes.provinces[pid]?.name;
                const label =
                  name && name.trim() !== '' ? `${name} (${pid})` : pid;
                void confirm({
                  title: 'Delete Province',
                  message: `Delete ${label} and any edges connected to it? You can undo this with Ctrl/Cmd+Z.`,
                  confirmLabel: 'Delete Province',
                }).then((ok) => {
                  if (ok) canvas.removeProvince(pid);
                });
              }}
              onConnectEdge={canvas.connectEdge}
              onCommitDraft={doc.commitDraft}
              onForkVersion={doc.forkAsNewVersion}
              onValidateServer={() => void doc.runServerValidation()}
              onPlaytest={() => void handlePlaytest()}
              onPublish={() => {
                if (!isSignedIn) {
                  onOpenAuth('Sign in to publish custom maps.', 'signin');
                  return;
                }
                void doc.publishMap();
              }}
              onUnpublish={() => void doc.unpublishMap()}
              onHostMatch={() => onHostWithMap(doc.draft.manifest.id)}
              onDelete={() => void handleDelete()}
              onNavigateStage={setStage}
              silhouetteOverride={coastlineLod.displayDraft.lockedSilhouette}
              triggerToast={triggerToast}
            />
          </StudioRightSidebar>
        </div>
      )}

      <StudioLibraryModal
        open={libraryOpen}
        library={doc.library}
        onClose={() => setLibraryOpen(false)}
        onOpenWorldCrop={() => {
          setLibraryOpen(false);
          openWorldCrop();
        }}
        onLoadMap={(mapId, event) => void handleOpenMap(mapId, event)}
      />
      {confirmModal}
    </div>
  );
}
