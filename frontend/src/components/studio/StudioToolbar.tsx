import { FolderOpen, Play, Redo2, Save, Undo2 } from 'lucide-react';
import type {
  StudioStage,
  StudioWorkspaceMode,
} from '../../utils/studio/studioTypes';
import { Button } from '../ui/Button';
import { SegmentedControl, type SegmentedOption } from '../ui/SegmentedControl';
import styles from './MapStudioPage.module.css';

export type StudioToolbarStep = 'world-crop' | 'silhouette' | StudioStage;

export const STUDIO_STAGE_OPTIONS: { value: StudioStage; label: string }[] = [
  { value: 'nodes', label: 'Nodes' },
  { value: 'borders', label: 'Borders' },
  { value: 'style', label: 'Style' },
  { value: 'nations', label: 'Nations' },
  { value: 'publish', label: 'Publish' },
];

export interface StudioToolbarProps {
  workspaceMode: StudioWorkspaceMode;
  worldCropPhase: 'select' | 'author';
  hasSilhouette: boolean;
  hasActiveDraft: boolean;
  onOpenWorldCrop: () => void;
  onOpenSilhouette: () => void;
  stage: StudioStage;
  onSelectStage: (next: StudioStage) => void;
  draftName: string;
  isPublic: boolean;
  dirty: boolean;
  loadingMap: boolean;
  saving: boolean;
  canSave?: boolean;
  rulesChanged: boolean;
  canUndo: boolean;
  canRedo: boolean;
  clientValid: boolean;
  firstClientError?: string;
  onOpenLibrary: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  onPlaytest: () => void;
}

export function StudioToolbar({
  workspaceMode,
  worldCropPhase,
  hasSilhouette,
  hasActiveDraft,
  onOpenWorldCrop,
  onOpenSilhouette,
  stage,
  onSelectStage,
  draftName,
  isPublic,
  dirty,
  loadingMap,
  saving,
  canSave = true,
  rulesChanged,
  canUndo,
  canRedo,
  clientValid,
  firstClientError,
  onOpenLibrary,
  onUndo,
  onRedo,
  onSave,
  onPlaytest,
}: StudioToolbarProps) {
  const statusLabel = loadingMap
    ? 'Loading...'
    : isPublic
      ? dirty
        ? 'Published (Unsaved)'
        : 'Published'
      : dirty
        ? 'Unsaved'
        : 'Draft';

  const workflowOptions: SegmentedOption<StudioToolbarStep>[] = [
    {
      value: 'world-crop',
      label: (
        <>
          <span className={styles.stepNum} aria-hidden="true">
            1
          </span>
          <span>Crop</span>
        </>
      ),
      testId: 'studio-step-world-crop',
    },
    {
      value: 'silhouette',
      label: (
        <>
          <span className={styles.stepNum} aria-hidden="true">
            2
          </span>
          <span>Silhouette</span>
        </>
      ),
      disabled: !hasSilhouette,
      title: !hasSilhouette
        ? 'Generate a silhouette from Crop first'
        : undefined,
      testId: 'studio-step-silhouette',
    },
    ...STUDIO_STAGE_OPTIONS.map((opt, idx) => ({
      value: opt.value as StudioToolbarStep,
      label: (
        <>
          <span className={styles.stepNum} aria-hidden="true">
            {idx + 3}
          </span>
          <span>{opt.label}</span>
        </>
      ),
      disabled: !hasActiveDraft,
      title: !hasActiveDraft
        ? 'Place at least 2 nodes in Silhouette and click Continue to Studio first'
        : undefined,
    })),
  ];

  const activeStep: StudioToolbarStep =
    workspaceMode === 'world-crop'
      ? worldCropPhase === 'author'
        ? 'silhouette'
        : 'world-crop'
      : stage;

  return (
    <div className={styles.studioToolbar}>
      <div className={styles.toolbarGroup}>
        <Button
          size="sm"
          variant="secondary"
          data-testid="studio-library-btn"
          onClick={onOpenLibrary}
        >
          <FolderOpen size={14} />
          <span>Maps</span>
        </Button>
        {hasActiveDraft ? (
          <>
            <span className={styles.draftTitle}>{draftName}</span>
            <span className={styles.statusPill} data-public={String(isPublic)}>
              {statusLabel}
            </span>
          </>
        ) : (
          <span className={styles.draftTitle}>New World Map</span>
        )}
      </div>

      <div className={styles.toolbarGroup}>
        <SegmentedControl
          semantics="tabs"
          tone="gold"
          ariaLabel="Map Studio stages"
          value={activeStep}
          onChange={(next) => {
            if (next === 'world-crop') {
              onOpenWorldCrop();
            } else if (next === 'silhouette') {
              onOpenSilhouette();
            } else {
              onSelectStage(next);
            }
          }}
          options={workflowOptions}
        />
      </div>

      {workspaceMode === 'manual' ? (
        <div className={styles.toolbarGroup}>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            disabled={!canUndo}
            onClick={onUndo}
          >
            <Undo2 size={14} />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Redo"
            title="Redo (Ctrl+Y)"
            disabled={!canRedo}
            onClick={onRedo}
          >
            <Redo2 size={14} />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!canSave || saving || loadingMap || rulesChanged}
            title={
              !canSave
                ? 'Saving custom maps is currently disabled — use Playtest to try your map in a live sandbox.'
                : undefined
            }
            data-testid="studio-save-btn"
            onClick={onSave}
          >
            <Save size={14} />
            <span>{saving ? 'Saving...' : 'Save Draft'}</span>
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={loadingMap || rulesChanged}
            title={!clientValid ? firstClientError : undefined}
            data-testid="studio-toolbar-playtest-btn"
            onClick={onPlaytest}
          >
            <Play size={14} />
            <span>Playtest</span>
          </Button>
        </div>
      ) : (
        <div className={styles.toolbarGroup} aria-hidden="true" />
      )}
    </div>
  );
}
