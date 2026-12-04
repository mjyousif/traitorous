import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Globe,
  Play,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { cx } from '../../../utils/cx';
import type {
  MapValidationReport,
  StudioDraft,
} from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { StageImportCard } from './StageImportCard';
import styles from './StudioInspector.module.css';

export interface PublishInspectorProps {
  draft: StudioDraft;
  clientReport: MapValidationReport;
  serverReport: MapValidationReport | null;
  validating: boolean;
  publishing: boolean;
  isSignedIn: boolean;
  onValidateServer: () => void;
  onPlaytest: () => void;
  onPublish: () => void;
  onUnpublish: () => void;
  onHostMatch: () => void;
  onDelete: () => void;
  onSelectProvince: (provinceId: string) => void;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
  triggerToast?: (msg: string) => void;
}

export function PublishInspector({
  draft,
  clientReport,
  serverReport,
  validating,
  publishing,
  isSignedIn,
  onValidateServer,
  onPlaytest,
  onPublish,
  onUnpublish,
  onHostMatch,
  onDelete,
  onSelectProvince,
  onCommitDraft,
  triggerToast,
}: PublishInspectorProps) {
  const activeReport = serverReport ?? clientReport;

  const handleDownloadJson = () => {
    const bundle = {
      manifest: draft.manifest,
      nodes: draft.nodes,
      geometry: draft.geometry,
      style: draft.style,
      openings: draft.openings,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${draft.manifest.id}.map-pack.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className={cx(styles.inspectorBody, scrollbarStyles.thin)}
      data-testid="studio-publish-inspector"
    >
      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Pre-Publish Validation</h3>
        {activeReport.valid ? (
          <div
            className={styles.validBanner}
            data-testid="studio-validation-ok"
          >
            <CheckCircle2 size={16} />
            <span>
              {serverReport
                ? 'DATC Engine & 4-Layer Pack Validated!'
                : 'Client Checks Passed — Run Full DATC Check'}
            </span>
          </div>
        ) : (
          <div className={styles.issueList}>
            {activeReport.errors.map((issue) => (
              <button
                key={`${issue.code}_${issue.provinceId ?? ''}_${issue.message}`}
                type="button"
                className={styles.issueBtn}
                data-severity="error"
                onClick={() => {
                  if (issue.provinceId) onSelectProvince(issue.provinceId);
                }}
              >
                <AlertCircle size={14} />
                <span>{issue.message}</span>
              </button>
            ))}
          </div>
        )}

        {activeReport.warnings.length > 0 && (
          <div className={styles.issueList}>
            {activeReport.warnings.map((w) => (
              <button
                key={`${w.code}_${w.provinceId ?? ''}_${w.message}`}
                type="button"
                className={styles.issueBtn}
                data-severity="warning"
                onClick={() => {
                  if (w.provinceId) onSelectProvince(w.provinceId);
                }}
              >
                <AlertTriangle size={14} />
                <span>{w.message}</span>
              </button>
            ))}
          </div>
        )}

        <Button
          variant="secondary"
          fullWidth
          disabled={validating}
          data-testid="studio-validate-btn"
          onClick={onValidateServer}
        >
          <ShieldCheck size={15} />
          <span>
            {validating ? 'Running DATC Check...' : 'Run Full DATC Validation'}
          </span>
        </Button>
      </div>

      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Playtest &amp; Lifecycle</h3>
        <Button
          variant="primary"
          fullWidth
          disabled={!clientReport.valid || publishing}
          data-testid="studio-playtest-btn"
          onClick={onPlaytest}
        >
          <Play size={15} />
          <span>Playtest in Live Sandbox</span>
        </Button>

        {!isSignedIn && (
          <p className={styles.mutedHint}>
            Sign in to save drafts to your account, upload custom art, and
            publish maps for multiplayer games.
          </p>
        )}

        {draft.meta.isPublic ? (
          <>
            <Button
              variant="primary"
              fullWidth
              data-testid="studio-host-custom-btn"
              onClick={onHostMatch}
            >
              <Globe size={15} />
              <span>Host Match with This Map</span>
            </Button>
            <Button
              variant="secondary"
              fullWidth
              disabled={publishing || !isSignedIn}
              data-testid="studio-unpublish-btn"
              onClick={onUnpublish}
            >
              <span>Revert to Private Draft</span>
            </Button>
          </>
        ) : (
          <Button
            variant="secondary"
            fullWidth
            disabled={!clientReport.valid || publishing}
            data-testid="studio-publish-btn"
            onClick={onPublish}
          >
            <Globe size={15} />
            <span>{publishing ? 'Publishing...' : 'Publish to Lobby'}</span>
          </Button>
        )}

        <div className={styles.row2}>
          <Button size="sm" variant="ghost" onClick={handleDownloadJson}>
            <Download size={13} />
            <span>Export JSON</span>
          </Button>
          <Button
            size="sm"
            variant="danger-soft"
            disabled={draft.isNewUnsaved || !isSignedIn}
            onClick={onDelete}
          >
            <Trash2 size={13} />
            <span>Delete Map</span>
          </Button>
        </div>
      </div>

      <StageImportCard
        draft={draft}
        stage="publish"
        title="Import / Export Full Map Pack"
        hint="Import or paste a complete 4-layer `.map-pack.json` bundle (manifest, nodes, geometry, style)."
        onCommitDraft={onCommitDraft}
        triggerToast={triggerToast}
      />
    </div>
  );
}
