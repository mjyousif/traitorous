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
  StudioStage,
} from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { RulesLockBanner } from './RulesLockBanner';
import styles from './StudioInspector.module.css';

export interface PublishInspectorProps {
  draft: StudioDraft;
  clientReport: MapValidationReport;
  serverReport: MapValidationReport | null;
  validating: boolean;
  publishing: boolean;
  /** The map being opened is still loading; lifecycle actions wait for it. */
  loadingMap?: boolean;
  isSignedIn: boolean;
  canPublish?: boolean;
  rulesChanged?: boolean;
  onForkVersion?: () => void;
  onValidateServer: () => void;
  onPlaytest: () => void;
  onPublish: () => void;
  onUnpublish: () => void;
  onHostMatch: () => void;
  onDelete: () => void;
  onSelectProvince: (provinceId: string) => void;
  onNavigateStage?: (stage: StudioStage) => void;
}

export function PublishInspector({
  draft,
  clientReport,
  serverReport,
  validating,
  publishing,
  loadingMap = false,
  isSignedIn,
  canPublish = true,
  rulesChanged,
  onForkVersion,
  onValidateServer,
  onPlaytest,
  onPublish,
  onUnpublish,
  onHostMatch,
  onDelete,
  onSelectProvince,
  onNavigateStage,
}: PublishInspectorProps) {
  const activeReport = serverReport ?? clientReport;
  const effectiveValid =
    clientReport.valid && (serverReport ? serverReport.valid : true);
  const busy = publishing || loadingMap;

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
      <RulesLockBanner
        rulesLocked={draft.meta.rulesLocked}
        rulesChanged={rulesChanged}
        onForkVersion={onForkVersion}
      />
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
                  if (issue.provinceId) {
                    onSelectProvince(issue.provinceId);
                  } else if (
                    issue.powerId ||
                    issue.code === 'NO_STARTING_UNITS' ||
                    issue.code === 'TOO_FEW_POWERS'
                  ) {
                    onNavigateStage?.('nations');
                  }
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
                  if (w.provinceId) {
                    onSelectProvince(w.provinceId);
                  } else if (w.powerId) {
                    onNavigateStage?.('nations');
                  }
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
          disabled={validating || loadingMap}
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
          disabled={!effectiveValid || busy || Boolean(rulesChanged)}
          data-testid="studio-playtest-btn"
          onClick={onPlaytest}
        >
          <Play size={15} />
          <span>Playtest in Live Sandbox</span>
        </Button>

        {!isSignedIn && canPublish && (
          <p className={styles.mutedHint}>
            Sign in to save drafts to your account and publish maps for
            multiplayer games.
          </p>
        )}

        {draft.meta.isPublic ? (
          <>
            <Button
              variant="primary"
              fullWidth
              disabled={loadingMap}
              data-testid="studio-host-custom-btn"
              onClick={onHostMatch}
            >
              <Globe size={15} />
              <span>Host Match with This Map</span>
            </Button>
            <Button
              variant="secondary"
              fullWidth
              disabled={busy || !isSignedIn || !canPublish}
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
            disabled={
              !effectiveValid || busy || Boolean(rulesChanged) || !canPublish
            }
            data-testid="studio-publish-btn"
            onClick={onPublish}
          >
            <Globe size={15} />
            <span>{publishing ? 'Publishing...' : 'Publish to Lobby'}</span>
          </Button>
        )}

        {!canPublish && (
          <p
            className={styles.mutedHint}
            data-testid="studio-publish-gated-hint"
          >
            Saving and publishing custom maps is currently disabled. You can
            design maps, export JSON, and playtest them in live sandboxes today.
          </p>
        )}

        <div className={styles.row2}>
          <Button size="sm" variant="ghost" onClick={handleDownloadJson}>
            <Download size={13} />
            <span>Export JSON</span>
          </Button>
          <Button
            size="sm"
            variant="danger-soft"
            data-testid="studio-delete-btn"
            disabled={
              !canPublish ||
              draft.isNewUnsaved ||
              !isSignedIn ||
              loadingMap ||
              Boolean(draft.meta.rulesLocked)
            }
            onClick={onDelete}
          >
            <Trash2 size={13} />
            <span>Delete Map</span>
          </Button>
        </div>
        {draft.meta.rulesLocked && (
          <p className={styles.mutedHint}>
            Maps used by multiplayer matches cannot be deleted. Revert to
            Private Draft to hide it from new lobbies.
          </p>
        )}
      </div>
    </div>
  );
}
