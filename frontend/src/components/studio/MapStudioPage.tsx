import {
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Play,
  Redo2,
  Save,
  Undo2,
} from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import type { AuthUser } from '../../types/diplomacy';
import type {
  StudioLayerVisibility,
  StudioStage,
  StudioTool,
  StudioWorkspaceMode,
} from '../../utils/studio/studioTypes';
import { useConfirm } from '../modal/ConfirmModal';
import { Button } from '../ui/Button';
import { SegmentedControl } from '../ui/SegmentedControl';
import { useStudioCanvas } from './hooks/useStudioCanvas';
import { useStudioDocument } from './hooks/useStudioDocument';
import { useTerrainBrush } from './hooks/useTerrainBrush';
import { AiFileInspector } from './inspectors/AiFileInspector';
import { ArtInspector } from './inspectors/ArtInspector';
import { BordersInspector } from './inspectors/BordersInspector';
import { NationsInspector } from './inspectors/NationsInspector';
import { NodesInspector } from './inspectors/NodesInspector';
import { PublishInspector } from './inspectors/PublishInspector';
import { StyleInspector } from './inspectors/StyleInspector';
import styles from './MapStudioPage.module.css';
import { StudioCanvas } from './StudioCanvas';
import { StudioLibraryModal } from './StudioLibraryModal';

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
  /** Whether art uploads are allowed (off when hosted with no DMCA agent). */
  artUploadsEnabled?: boolean;
  triggerToast: (msg: string) => void;
}

const STAGE_OPTIONS: { value: StudioStage; label: string }[] = [
  { value: 'nodes', label: 'Nodes' },
  { value: 'borders', label: 'Borders' },
  { value: 'art', label: 'Art' },
  { value: 'style', label: 'Style' },
  { value: 'nations', label: 'Nations' },
  { value: 'publish', label: 'Publish' },
];

export function MapStudioPage({
  initialMapId,
  authUser,
  onOpenAuth,
  onPlaytestMap,
  onHostWithMap,
  artUploadsEnabled = false,
  triggerToast,
}: MapStudioPageProps) {
  const [workspaceMode, setWorkspaceMode] =
    useState<StudioWorkspaceMode>('manual');
  const [stage, setStage] = useState<StudioStage>('nodes');
  const [tool, setTool] = useState<StudioTool>('select');
  const [vertexEditMode, setVertexEditMode] = useState(false);
  const [selectedProvinceId, setSelectedProvinceId] = useState<string | null>(
    null,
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

  const doc = useStudioDocument({ initialMapId, triggerToast });
  const terrainBrush = useTerrainBrush(triggerToast);
  const canvas = useStudioCanvas({
    draft: doc.draft,
    stage,
    tool,
    vertexEditMode,
    selectedProvinceId,
    onSelectProvince: setSelectedProvinceId,
    onCommitDraft: doc.commitDraft,
    triggerToast,
  });

  const brushActive =
    workspaceMode === 'manual' &&
    stage === 'borders' &&
    terrainBrush.brushMode !== 'none';

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (brushActive && e.button === 0 && !e.shiftKey) {
      terrainBrush.beginStroke(
        canvas.clientToSvg(e.clientX, e.clientY),
        doc.draft,
      );
      return;
    }
    canvas.handleSvgPointerDown(e);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (brushActive) {
      terrainBrush.continueStroke(canvas.clientToSvg(e.clientX, e.clientY));
    }
    canvas.handleSvgPointerMove(e);
  };

  const handleCanvasPointerUp = () => {
    terrainBrush.endStroke();
    canvas.handleSvgPointerUp();
  };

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
      triggerToast('Resolve validation errors before playtesting.');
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
    if (ok) await doc.deleteCurrentMap();
  };

  return (
    <div
      className={styles.studioRoot}
      data-testid="map-studio-page"
      data-map-id={doc.draft.manifest.id}
      data-loading={doc.loadingMap}
    >
      <div className={styles.studioToolbar}>
        <div className={styles.toolbarGroup}>
          <Button
            size="sm"
            variant="secondary"
            data-testid="studio-library-btn"
            onClick={() => {
              void doc.fetchLibrary();
              setLibraryOpen(true);
            }}
          >
            <FolderOpen size={14} />
            <span>Maps</span>
          </Button>
          <span className={styles.draftTitle}>{doc.draft.manifest.name}</span>
          <span
            className={styles.statusPill}
            data-public={String(doc.draft.meta.isPublic)}
          >
            {doc.loadingMap
              ? 'Loading...'
              : doc.draft.meta.isPublic
                ? 'Published'
                : doc.dirty
                  ? 'Unsaved'
                  : 'Draft'}
          </span>
        </div>

        <div className={styles.toolbarGroup}>
          <SegmentedControl
            semantics="tabs"
            tone="gold"
            ariaLabel="Studio workspace mode"
            value={workspaceMode}
            onChange={setWorkspaceMode}
            options={[
              { value: 'manual', label: 'Manual' },
              { value: 'ai-file', label: 'File / AI' },
              { value: 'world-crop', label: 'World Crop' },
            ]}
          />
          {workspaceMode === 'manual' && (
            <SegmentedControl
              semantics="tabs"
              tone="gold"
              ariaLabel="Map Studio stages"
              value={stage}
              onChange={setStage}
              options={STAGE_OPTIONS}
            />
          )}
        </div>

        <div className={styles.toolbarGroup}>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Undo"
            disabled={!doc.canUndo}
            onClick={doc.undo}
          >
            <Undo2 size={14} />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Redo"
            disabled={!doc.canRedo}
            onClick={doc.redo}
          >
            <Redo2 size={14} />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={doc.saving || doc.loadingMap || doc.rulesChanged}
            data-testid="studio-save-btn"
            onClick={() => void handleSave()}
          >
            <Save size={14} />
            <span>{doc.saving ? 'Saving...' : 'Save Draft'}</span>
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={
              !doc.clientReport.valid || doc.loadingMap || doc.rulesChanged
            }
            data-testid="studio-toolbar-playtest-btn"
            onClick={() => void handlePlaytest()}
          >
            <Play size={14} />
            <span>Playtest</span>
          </Button>
        </div>
      </div>

      {workspaceMode === 'world-crop' ? (
        <Suspense
          fallback={
            <div className={styles.workspaceBody}>Loading World Cropper…</div>
          }
        >
          <WorldCropWorkspace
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
              terrainBrush.applyMask(res.terrainMask);
              terrainBrush.setShowMaskOverlay(false);
              doc.commitDraft(() => res.draft, {
                recordUndo: true,
                syncEdges: true,
              });
              setWorkspaceMode('manual');
              setStage('borders');
              triggerToast(res.summary);
            }}
          />
        </Suspense>
      ) : (
        <div className={styles.workspaceBody}>
          <StudioCanvas
            draft={doc.draft}
            liveMapPack={doc.liveMapPack}
            stage={stage}
            tool={tool}
            vertexEditMode={vertexEditMode}
            brushActive={brushActive}
            maskPreviewUrl={terrainBrush.maskPreviewUrl}
            showMaskOverlay={
              workspaceMode === 'manual' &&
              stage === 'borders' &&
              terrainBrush.showMaskOverlay
            }
            selectedProvinceId={selectedProvinceId}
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
            onSvgPointerDown={handleCanvasPointerDown}
            onNodePointerDown={canvas.handleNodePointerDown}
            onSvgPointerMove={handleCanvasPointerMove}
            onSvgPointerUp={handleCanvasPointerUp}
          />

          <aside
            className={styles.inspectorSidebar}
            data-collapsed={mobileInspectorCollapsed}
          >
            <div className={styles.inspectorHeader}>
              <span>
                {workspaceMode === 'ai-file'
                  ? 'File & AI Blueprint Workspace'
                  : `${STAGE_OPTIONS.find((s) => s.value === stage)?.label} Inspector`}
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

            {!mobileInspectorCollapsed &&
              (workspaceMode === 'ai-file' ? (
                <AiFileInspector
                  draft={doc.draft}
                  clientReport={doc.clientReport}
                  serverReport={doc.serverReport}
                  validating={doc.validating}
                  terrainBrush={terrainBrush}
                  onValidateServer={() => void doc.runServerValidation()}
                  onSelectProvince={(pid) => {
                    setSelectedProvinceId(pid);
                    setWorkspaceMode('manual');
                    setStage('nodes');
                  }}
                  onCommitDraft={doc.commitDraft}
                  triggerToast={triggerToast}
                />
              ) : (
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
                    />
                  )}
                  {stage === 'borders' && (
                    <BordersInspector
                      draft={doc.draft}
                      vertexEditMode={vertexEditMode}
                      onToggleVertexEditMode={setVertexEditMode}
                      terrainBrush={terrainBrush}
                      onCommitDraft={doc.commitDraft}
                      triggerToast={triggerToast}
                    />
                  )}
                  {stage === 'art' && (
                    <ArtInspector
                      draft={doc.draft}
                      onCommitDraft={doc.commitDraft}
                      uploadsEnabled={artUploadsEnabled}
                      onUploadArtFile={async (assetPath, file) => {
                        if (!isSignedIn) {
                          onOpenAuth(
                            'Sign in to upload map artwork.',
                            'signin',
                          );
                          return null;
                        }
                        return await doc.uploadArtFile(assetPath, file);
                      }}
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
                      onCommitDraft={doc.commitDraft}
                      uploadsEnabled={artUploadsEnabled}
                      rulesChanged={doc.rulesChanged}
                      onForkVersion={doc.forkAsNewVersion}
                      onUploadArtFile={async (assetPath, fileOrSvg) => {
                        if (!isSignedIn) {
                          onOpenAuth(
                            'Sign in to upload custom flags.',
                            'signin',
                          );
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
                          onOpenAuth(
                            'Sign in to publish custom maps.',
                            'signin',
                          );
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
                    />
                  )}
                </>
              ))}
          </aside>
        </div>
      )}

      <StudioLibraryModal
        open={libraryOpen}
        library={doc.library}
        onClose={() => setLibraryOpen(false)}
        onStartTemplate={doc.startTemplate}
        onLoadMap={(mapId, clone) => void doc.loadMapIntoStudio(mapId, clone)}
      />
      {confirmModal}
    </div>
  );
}
