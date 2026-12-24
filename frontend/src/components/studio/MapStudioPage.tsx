import { ChevronDown, ChevronUp } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import type { AuthUser } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import type {
  StudioLayerVisibility,
  StudioStage,
  StudioTool,
  StudioWorkspaceMode,
} from '../../utils/studio/studioTypes';
import { useConfirm } from '../modal/ConfirmModal';
import { Button } from '../ui/Button';
import { useStudioCanvas } from './hooks/useStudioCanvas';
import { useStudioDocument } from './hooks/useStudioDocument';
import {
  BordersInspector,
  type LockedEikonalSettings,
} from './inspectors/BordersInspector';
import { NationsInspector } from './inspectors/NationsInspector';
import { NodesInspector } from './inspectors/NodesInspector';
import { PublishInspector } from './inspectors/PublishInspector';
import { StyleInspector } from './inspectors/StyleInspector';
import styles from './MapStudioPage.module.css';
import { StudioCanvas } from './StudioCanvas';
import { StudioLibraryModal } from './StudioLibraryModal';
import { STUDIO_STAGE_OPTIONS, StudioToolbar } from './StudioToolbar';

const WorldCropWorkspace = lazy(() =>
  import('./worldCrop/WorldCropWorkspace').then((m) => ({
    default: m.WorldCropWorkspace,
  })),
);

export interface MapStudioPageProps {
  initialMapId?: string | null;
  authUser: AuthUser | null;
  onOpenAuth: (reason?: string, tab?: 'signin' | 'signup') => void;
  onPlaytestMap: (mapId: string) => Promise<void>;
  onHostWithMap: (mapId: string) => void;
  onMapIdChange?: (mapId: string | null) => void;
  /** Whether art uploads are allowed (off when hosted with no DMCA agent). */
  artUploadsEnabled?: boolean;
  triggerToast: (msg: string) => void;
}

const DEFAULT_LOCKED_SETTINGS: LockedEikonalSettings = {
  borderRespect: 0.75,
  terrainFriction: 0.75,
  edgePull: 0.55,
  borderSmoothing: 3,
};

export function MapStudioPage({
  initialMapId,
  authUser,
  onOpenAuth,
  onPlaytestMap,
  onHostWithMap,
  onMapIdChange,
  artUploadsEnabled = false,
  triggerToast,
}: MapStudioPageProps) {
  const [workspaceMode, setWorkspaceMode] = useState<StudioWorkspaceMode>(
    initialMapId ? 'manual' : 'world-crop',
  );
  const [worldCropMounted, setWorldCropMounted] = useState(!initialMapId);
  const [worldCropPhase, setWorldCropPhase] = useState<'select' | 'author'>(
    'select',
  );
  const [hasSilhouette, setHasSilhouette] = useState(false);
  const [hasActiveDraft, setHasActiveDraft] = useState(Boolean(initialMapId));
  const [stage, setStage] = useState<StudioStage>('nodes');
  const [tool, setTool] = useState<StudioTool>('select');
  const [selectedProvinceId, setSelectedProvinceId] = useState<string | null>(
    null,
  );
  const [highlightedProvinceIds, setHighlightedProvinceIds] = useState<
    string[]
  >([]);
  const [lockedSettings, setLockedSettings] = useState<LockedEikonalSettings>(
    DEFAULT_LOCKED_SETTINGS,
  );
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [mobileInspectorCollapsed, setMobileInspectorCollapsed] =
    useState(false);
  const [layers, setLayers] = useState<StudioLayerVisibility>({
    graph: true,
    borders: true,
    art: true,
    markers: true,
    labels: true,
  });
  const { confirm, confirmModal } = useConfirm();

  const doc = useStudioDocument({ initialMapId, onMapIdChange, triggerToast });
  const canvas = useStudioCanvas({
    draft: doc.draft,
    stage,
    tool,
    vertexEditMode: false,
    selectedProvinceId,
    onSelectProvince: (pid) => {
      setHighlightedProvinceIds([]);
      setSelectedProvinceId(pid);
    },
    onCommitDraft: doc.commitDraft,
    onPushUndoSnapshot: doc.pushUndoSnapshot,
    triggerToast,
  });

  useEffect(() => {
    if (initialMapId) {
      setHasActiveDraft(true);
      setWorkspaceMode('manual');
    }
  }, [initialMapId]);

  useEffect(() => {
    if (workspaceMode !== 'manual') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        doc.undo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        doc.redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc.redo, doc.undo, workspaceMode]);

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

  const handleDelete = async () => {
    const ok = await confirm({
      title: 'Delete Custom Map',
      message: `Permanently delete '${doc.draft.manifest.name}'? This removes the map pack from Studio (maps used by multiplayer matches cannot be deleted).`,
      confirmLabel: 'Delete Map',
    });
    if (ok) {
      const deleted = await doc.deleteCurrentMap();
      if (deleted) {
        setHasActiveDraft(false);
        setSelectedProvinceId(null);
        setHighlightedProvinceIds([]);
        setWorldCropMounted(true);
        setWorldCropPhase('select');
        setWorkspaceMode('world-crop');
      }
    }
  };

  return (
    <div
      className={styles.studioRoot}
      data-testid="map-studio-page"
      data-map-id={doc.draft.manifest.id}
      data-loading={doc.loadingMap}
    >
      <StudioToolbar
        workspaceMode={workspaceMode}
        worldCropPhase={worldCropPhase}
        hasSilhouette={hasSilhouette}
        hasActiveDraft={hasActiveDraft}
        onOpenWorldCrop={() => {
          setWorldCropMounted(true);
          setWorldCropPhase('select');
          setWorkspaceMode('world-crop');
        }}
        onOpenSilhouette={() => {
          setWorldCropMounted(true);
          setWorldCropPhase('author');
          setWorkspaceMode('world-crop');
        }}
        stage={stage}
        onSelectStage={(nextStage) => {
          setHighlightedProvinceIds([]);
          setWorkspaceMode('manual');
          setStage(nextStage);
        }}
        draftName={doc.draft.manifest.name}
        isPublic={doc.draft.meta.isPublic}
        dirty={doc.dirty}
        loadingMap={doc.loadingMap}
        saving={doc.saving}
        rulesChanged={doc.rulesChanged}
        canUndo={doc.canUndo}
        canRedo={doc.canRedo}
        clientValid={doc.clientReport.valid}
        firstClientError={doc.clientReport.errors[0]?.message}
        onOpenLibrary={() => {
          void doc.fetchLibrary();
          setLibraryOpen(true);
        }}
        onUndo={doc.undo}
        onRedo={doc.redo}
        onSave={() => void handleSave()}
        onPlaytest={() => void handlePlaytest()}
      />

      {worldCropMounted && (
        <div
          className={cx(
            styles.workspaceBody,
            workspaceMode !== 'world-crop' && styles.workspaceHidden,
          )}
        >
          <Suspense
            fallback={
              <div className={styles.workspaceBody}>Loading World Cropper…</div>
            }
          >
            <WorldCropWorkspace
              phase={worldCropPhase}
              onPhaseChange={setWorldCropPhase}
              onSilhouetteReadyChange={setHasSilhouette}
              triggerToast={triggerToast}
              onHandoffToStudio={async ({ silhouette, nodes, edges }) => {
                const { buildStudioHandoffDraft } = await import(
                  '../../utils/studio/worldCrop/studioHandoff'
                );
                const res = buildStudioHandoffDraft(
                  doc.draft,
                  silhouette,
                  nodes,
                  edges,
                );
                doc.commitDraft(() => res.draft, {
                  recordUndo: true,
                  syncEdges: true,
                });
                setLockedSettings(DEFAULT_LOCKED_SETTINGS);
                setSelectedProvinceId(null);
                setHighlightedProvinceIds([]);
                setHasActiveDraft(true);
                setWorkspaceMode('manual');
                setStage('nodes');
                triggerToast(res.summary);
              }}
            />
          </Suspense>
        </div>
      )}
      {workspaceMode === 'manual' && (
        <div className={styles.workspaceBody}>
          <StudioCanvas
            draft={doc.draft}
            liveMapPack={doc.liveMapPack}
            stage={stage}
            tool={tool}
            vertexEditMode={false}
            selectedProvinceId={selectedProvinceId}
            highlightedProvinceIds={highlightedProvinceIds}
            layers={layers}
            onToggleLayer={(key) =>
              setLayers((prev) => ({ ...prev, [key]: !prev[key] }))
            }
            svgRef={canvas.svgRef}
            zoom={canvas.zoom}
            pan={canvas.pan}
            edgeSourceId={canvas.edgeSourceId}
            pointerSvg={canvas.pointerSvg}
            crossingFlashIds={canvas.crossingFlashIds}
            onSetDrag={canvas.setDrag}
            onZoomBy={canvas.zoomBy}
            onFitView={canvas.fitView}
            onSvgPointerDown={canvas.handleSvgPointerDown}
            onNodePointerDown={canvas.handleNodePointerDown}
            onSvgPointerMove={canvas.handleSvgPointerMove}
            onSvgPointerUp={canvas.handleSvgPointerUp}
          />

          <aside
            className={styles.inspectorSidebar}
            data-collapsed={mobileInspectorCollapsed}
          >
            <div className={styles.inspectorHeader}>
              <span>
                {`${STUDIO_STAGE_OPTIONS.find((s) => s.value === stage)?.label} Inspector`}
              </span>
              <Button
                size="sm"
                variant="ghost"
                className={styles.mobileDrawerToggle}
                onClick={() => setMobileInspectorCollapsed((v) => !v)}
              >
                {mobileInspectorCollapsed ? (
                  <ChevronUp size={14} />
                ) : (
                  <ChevronDown size={14} />
                )}
              </Button>
            </div>

            {!mobileInspectorCollapsed && (
              <>
                {stage === 'nodes' && (
                  <NodesInspector
                    draft={doc.draft}
                    tool={tool}
                    onChangeTool={setTool}
                    selectedProvinceId={selectedProvinceId}
                    onSelectProvince={setSelectedProvinceId}
                    onCommitDraft={doc.commitDraft}
                    onRemoveProvince={canvas.removeProvince}
                    onConnectEdge={canvas.connectEdge}
                    clientReport={doc.clientReport}
                    rulesChanged={doc.rulesChanged}
                    onForkVersion={doc.forkAsNewVersion}
                    triggerToast={triggerToast}
                  />
                )}
                {stage === 'borders' && (
                  <BordersInspector
                    draft={doc.draft}
                    lockedSettings={lockedSettings}
                    onChangeLockedSettings={(patch) =>
                      setLockedSettings((prev) => ({ ...prev, ...patch }))
                    }
                    onCommitDraft={doc.commitDraft}
                    rulesChanged={doc.rulesChanged}
                    onForkVersion={doc.forkAsNewVersion}
                    highlightedProvinceIds={highlightedProvinceIds}
                    onHighlightProvinces={(ids) => {
                      setHighlightedProvinceIds(ids);
                      setSelectedProvinceId(ids[0] ?? null);
                    }}
                    triggerToast={triggerToast}
                  />
                )}
                {stage === 'style' && (
                  <StyleInspector
                    draft={doc.draft}
                    selectedProvinceId={selectedProvinceId}
                    onCommitDraft={doc.commitDraft}
                  />
                )}
                {stage === 'nations' && (
                  <NationsInspector
                    draft={doc.draft}
                    liveMapPack={doc.liveMapPack}
                    clientReport={doc.clientReport}
                    selectedProvinceId={selectedProvinceId}
                    onCommitDraft={doc.commitDraft}
                    uploadsEnabled={artUploadsEnabled}
                    rulesChanged={doc.rulesChanged}
                    onForkVersion={doc.forkAsNewVersion}
                    onUploadArtFile={async (assetPath, fileOrSvg) => {
                      if (!isSignedIn) {
                        onOpenAuth('Sign in to upload custom flags.', 'signin');
                        return null;
                      }
                      return await doc.uploadArtFile(assetPath, fileOrSvg);
                    }}
                  />
                )}
                {stage === 'publish' && (
                  <PublishInspector
                    draft={doc.draft}
                    clientReport={doc.clientReport}
                    serverReport={doc.serverReport}
                    validating={doc.validating}
                    publishing={doc.publishing}
                    loadingMap={doc.loadingMap}
                    isSignedIn={isSignedIn}
                    rulesChanged={doc.rulesChanged}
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
                    onSelectProvince={(pid) => {
                      setSelectedProvinceId(pid);
                      setStage('nodes');
                    }}
                    onNavigateStage={setStage}
                  />
                )}
              </>
            )}
          </aside>
        </div>
      )}

      <StudioLibraryModal
        open={libraryOpen}
        library={doc.library}
        onClose={() => setLibraryOpen(false)}
        onOpenWorldCrop={() => {
          setWorldCropMounted(true);
          setWorldCropPhase('select');
          setWorkspaceMode('world-crop');
        }}
        onLoadMap={(mapId, clone) => {
          setHasActiveDraft(true);
          setWorkspaceMode('manual');
          setStage('nodes');
          setSelectedProvinceId(null);
          setHighlightedProvinceIds([]);
          setTool('select');
          void doc.loadMapIntoStudio(mapId, clone);
        }}
      />
      {confirmModal}
    </div>
  );
}
