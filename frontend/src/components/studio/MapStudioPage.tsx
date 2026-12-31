import { ChevronDown, ChevronUp } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import type { AuthUser } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import type {
  BorderGenOptions,
  StudioDraft,
  StudioLayerVisibility,
  StudioStage,
  StudioTool,
  StudioWorkspaceMode,
} from '../../utils/studio/studioTypes';
import { DEFAULT_BORDER_OPTIONS } from '../../utils/studio/studioTypes';
import { useConfirm } from '../modal/ConfirmModal';
import { Button } from '../ui/Button';
import { useStudioCanvas } from './hooks/useStudioCanvas';
import { useStudioDocument } from './hooks/useStudioDocument';
import { BordersInspector } from './inspectors/BordersInspector';
import { NationsInspector } from './inspectors/NationsInspector';
import { NodesInspector } from './inspectors/NodesInspector';
import { PublishInspector } from './inspectors/PublishInspector';
import { StyleInspector } from './inspectors/StyleInspector';
import styles from './MapStudioPage.module.css';
import { StudioCanvas } from './StudioCanvas';
import { StudioHub } from './StudioHub';
import { StudioLibraryModal } from './StudioLibraryModal';
import { STUDIO_STAGE_OPTIONS, StudioToolbar } from './StudioToolbar';
import type { WorldCropHandoffPayload } from './worldCrop/WorldCropWorkspace';

const WorldCropWorkspace = lazy(() =>
  import('./worldCrop/WorldCropWorkspace').then((m) => ({
    default: m.WorldCropWorkspace,
  })),
);

export interface MapStudioPageProps {
  initialMapId?: string | null;
  initialDraft?: StudioDraft | null;
  authUser: AuthUser | null;
  isCompact?: boolean;
  canPublish?: boolean;
  onOpenAuth: (reason?: string, tab?: 'signin' | 'signup') => void;
  onPlaytestMap: (mapId: string) => Promise<void>;
  onPlaytestDraft?: (draft: StudioDraft) => Promise<void>;
  onHostWithMap: (mapId: string) => void;
  onMapIdChange?: (mapId: string | null) => void;
  triggerToast: (msg: string) => void;
}

export function MapStudioPage({
  initialMapId,
  initialDraft,
  authUser,
  isCompact = false,
  canPublish = true,
  onOpenAuth,
  onPlaytestMap,
  onPlaytestDraft,
  onHostWithMap,
  onMapIdChange,
  triggerToast,
}: MapStudioPageProps) {
  const [requestedMode, setWorkspaceMode] = useState<StudioWorkspaceMode>(
    initialMapId || initialDraft ? 'manual' : 'hub',
  );
  const [worldCropMounted, setWorldCropMounted] = useState(false);
  const [worldCropPhase, setWorldCropPhase] = useState<'select' | 'author'>(
    'select',
  );
  const [hasSilhouette, setHasSilhouette] = useState(false);
  const [stage, setStage] = useState<StudioStage>('nodes');
  const [tool, setTool] = useState<StudioTool>('select');
  const [selectedProvinceId, setSelectedProvinceId] = useState<string | null>(
    null,
  );
  const [previewSkinId, setPreviewSkinId] = useState<string | null>(null);
  const [highlightedProvinceIds, setHighlightedProvinceIds] = useState<
    string[]
  >([]);
  const [lockedSettings, setLockedSettings] = useState<BorderGenOptions>(
    DEFAULT_BORDER_OPTIONS,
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

  const doc = useStudioDocument({
    initialMapId,
    initialDraft,
    previewSkinId,
    onMapIdChange,
    triggerToast,
  });
  const canvas = useStudioCanvas({
    draft: doc.draft,
    stage,
    tool,
    selectedProvinceId,
    onSelectProvince: (pid) => {
      setHighlightedProvinceIds([]);
      setSelectedProvinceId(pid);
    },
    onCommitDraft: doc.commitDraft,
    triggerToast,
  });

  // With no map made or opened, manual editor falls back to the hub.
  const hasActiveDraft = doc.hasDocument || doc.loadingMap;
  const workspaceMode: StudioWorkspaceMode =
    requestedMode === 'manual' && !hasActiveDraft ? 'hub' : requestedMode;
  const openWorldCrop = (phase: 'select' | 'author') => {
    setWorldCropPhase(phase);
    setWorkspaceMode('world-crop');
  };

  // Once opened, the crop stays mounted, so its region and nodes survive the later steps.
  useEffect(() => {
    if (workspaceMode === 'world-crop') setWorldCropMounted(true);
  }, [workspaceMode]);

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
    if (!canPublish) {
      triggerToast('Saving custom maps is currently disabled.');
      return;
    }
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
    if (!canPublish || !isSignedIn) {
      if (onPlaytestDraft) {
        await onPlaytestDraft(doc.draft);
        return;
      }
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
      if (await doc.deleteCurrentMap()) setWorkspaceMode('hub');
    }
  };

  /** Asks before unsaved changes are lost to another map. */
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

  const showNewDocument = () => {
    setLockedSettings(DEFAULT_BORDER_OPTIONS);
    setSelectedProvinceId(null);
    setPreviewSkinId(null);
    setHighlightedProvinceIds([]);
    setTool('select');
    setStage('nodes');
    setWorkspaceMode('manual');
    canvas.fitView();
  };

  const handleOpenMap = async (mapId: string, event: React.MouseEvent) => {
    if (!(await confirmReplaceDraft(event))) return;
    setLibraryOpen(false);
    showNewDocument();
    await doc.loadMapIntoStudio(mapId);
  };

  const handleHandoff = async (
    { silhouette, nodes, crop }: WorldCropHandoffPayload,
    event: React.MouseEvent,
  ) => {
    if (!(await confirmReplaceDraft(event))) return;
    const { buildStudioHandoffDraft } = await import(
      '../../utils/studio/worldCrop/studioHandoff'
    );
    const { draft, summary } = buildStudioHandoffDraft(silhouette, nodes, crop);
    doc.openNewDraft(draft);
    showNewDocument();
    triggerToast(summary);
  };

  return (
    <div
      className={styles.studioRoot}
      data-testid="map-studio-page"
      data-map-id={doc.draft.manifest.id}
      data-loading={doc.loadingMap}
    >
      {workspaceMode === 'hub' ? (
        <StudioHub
          isSignedIn={isSignedIn}
          library={doc.library}
          loadingLibrary={doc.loadingLibrary}
          onCreateNewMap={() => openWorldCrop('select')}
          onOpenAuth={onOpenAuth}
          onOpenMap={(mapId, event) => void handleOpenMap(mapId, event)}
          onPlaytestMap={(mapId) => void onPlaytestMap(mapId)}
          onHostWithMap={onHostWithMap}
        />
      ) : (
        <StudioToolbar
          workspaceMode={workspaceMode}
          worldCropPhase={worldCropPhase}
          hasSilhouette={hasSilhouette}
          hasActiveDraft={hasActiveDraft}
          onOpenWorldCrop={() => openWorldCrop('select')}
          onOpenSilhouette={() => openWorldCrop('author')}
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
          canSave={canPublish}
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
      )}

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
              isCompact={isCompact}
              onPhaseChange={setWorldCropPhase}
              onSilhouetteReadyChange={setHasSilhouette}
              triggerToast={triggerToast}
              onHandoffToStudio={handleHandoff}
            />
          </Suspense>
        </div>
      )}
      {workspaceMode === 'manual' && (
        <div className={styles.workspaceBody}>
          <StudioCanvas
            draft={doc.draft}
            liveMapPack={doc.liveMapPack}
            bakingArt={doc.bakingPreviewArt}
            initialBakingArt={doc.initialBakingArt}
            isCompact={isCompact}
            stage={stage}
            tool={tool}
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
                    previewSkinId={previewSkinId}
                    onSelectPreviewSkin={setPreviewSkinId}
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
                    rulesChanged={doc.rulesChanged}
                    onForkVersion={doc.forkAsNewVersion}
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
                    canPublish={canPublish}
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
          setLibraryOpen(false);
          openWorldCrop('select');
        }}
        onLoadMap={(mapId, event) => void handleOpenMap(mapId, event)}
      />
      {confirmModal}
    </div>
  );
}
