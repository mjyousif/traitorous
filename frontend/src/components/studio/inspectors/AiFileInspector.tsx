import {
  AlertCircle,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Copy,
  ShieldCheck,
  Sparkles,
  Terminal,
  Upload,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { copyText as writeClipboardText } from '../../../utils/clipboard';
import { cx } from '../../../utils/cx';
import {
  type AiBriefParams,
  buildAiFeedbackPrompt,
  buildParameterizedAiPrompt,
} from '../../../utils/studio/aiMapPrompts';
import { auditBorderFidelity } from '../../../utils/studio/borderFidelity';
import { synthesizeBordersForDraft } from '../../../utils/studio/borderPipeline';
import type {
  BorderWorkflowMode,
  MapValidationReport,
  StudioDraft,
  StudioStage,
} from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import fieldStyles from '../../ui/FormField.module.css';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import type { TerrainBrushController } from '../hooks/useTerrainBrush';
import { StageImportCard } from './StageImportCard';
import styles from './StudioInspector.module.css';

export interface AiFileInspectorProps {
  draft: StudioDraft;
  clientReport: MapValidationReport;
  serverReport: MapValidationReport | null;
  validating: boolean;
  terrainBrush: TerrainBrushController;
  onValidateServer: () => void;
  onSelectProvince: (provinceId: string) => void;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
  triggerToast?: (msg: string) => void;
}

const IMPORT_STAGE_OPTIONS: { value: StudioStage; label: string }[] = [
  { value: 'publish', label: 'Full Map Pack (.map-pack.json)' },
  { value: 'nodes', label: 'Nodes & Edges (.nodes.json)' },
  { value: 'borders', label: 'Borders / Labeled SVG' },
  { value: 'nations', label: 'Nations & Starting Units JSON' },
  { value: 'style', label: 'Style & Anchors JSON' },
  { value: 'art', label: 'Art Alignment JSON' },
];

export function AiFileInspector({
  draft,
  clientReport,
  serverReport,
  validating,
  terrainBrush,
  onValidateServer,
  onSelectProvince,
  onCommitDraft,
  triggerToast,
}: AiFileInspectorProps) {
  const [brief, setBrief] = useState<AiBriefParams>(() => ({
    theme: draft.manifest.name || 'Custom Theater',
    powerCount: Math.max(2, draft.nodes.powers.length || 4),
    provinceCount: Math.max(
      12,
      Object.keys(draft.nodes.provinces).length || 24,
    ),
    width: draft.manifest.viewBox.width || 1200,
    height: draft.manifest.viewBox.height || 900,
    victoryCenters: Math.max(2, draft.manifest.victoryCenters || 8),
    workflow: 'mode-a',
  }));
  const [importStage, setImportStage] = useState<StudioStage>('publish');
  const [promptPreview, setPromptPreview] = useState<string | null>(null);

  const fidelity = useMemo(
    () => auditBorderFidelity(draft.nodes, draft.edges, draft.geometry),
    [draft.nodes, draft.edges, draft.geometry],
  );
  const activeReport = serverReport ?? clientReport;

  const copyText = async (text: string, label: string) => {
    const copied = await writeClipboardText(text);
    if (copied) {
      setPromptPreview(null);
      triggerToast?.(`Copied ${label} to clipboard.`);
    } else {
      setPromptPreview(text);
      triggerToast?.(`Clipboard unavailable — ${label} shown below.`);
    }
  };

  const runQuickBorders = (mode: BorderWorkflowMode) => {
    let summary = '';
    onCommitDraft(
      (prev) => {
        const res = synthesizeBordersForDraft(
          prev,
          {
            workflowMode: mode,
            style: 'organic',
            smoothing: 2,
            organicJitter: 0.15,
            coastRoughness: 0.6,
            inlandMeander: 0.35,
            curveSmoothing: 1,
            straightSeaLanes: true,
            seed: 42,
            autoPlaceAnchors: true,
          },
          terrainBrush.terrainMask,
        );
        summary = res.summary;
        return {
          ...prev,
          nodes: res.nodes ?? prev.nodes,
          edges: res.edges ?? prev.edges,
          geometry: res.geometry,
          style: { ...prev.style, provinces: res.provinceStyles },
        };
      },
      { recordUndo: true, syncEdges: mode === 'mask-auto-graph' },
    );
    if (summary) triggerToast?.(summary);
  };

  const cliCmd = `uv run python scripts/map_cli.py scaffold --id custom_map --name "${brief.theme}" --powers ${brief.powerCount} --provinces ${brief.provinceCount} --out custom_map.json`;

  return (
    <div
      className={cx(styles.inspectorBody, scrollbarStyles.thin)}
      data-testid="studio-ai-file-inspector"
    >
      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>
          <Bot
            size={12}
            style={{ verticalAlign: 'text-bottom', marginRight: 5 }}
          />
          Parameterized AI Map Brief
        </h3>
        <p className={styles.mutedHint}>
          Configure your theater specs and copy a strict schema prompt for an AI
          or autonomous CLI agent.
        </p>

        <div className={fieldStyles.field}>
          <label htmlFor="ai-brief-theme">Theme / Map Title</label>
          <input
            id="ai-brief-theme"
            value={brief.theme}
            onChange={(e) => setBrief((p) => ({ ...p, theme: e.target.value }))}
          />
        </div>

        <div className={styles.row3}>
          <div className={fieldStyles.field}>
            <label htmlFor="ai-brief-powers">Powers</label>
            <input
              id="ai-brief-powers"
              type="number"
              min={2}
              max={12}
              value={brief.powerCount}
              onChange={(e) =>
                setBrief((p) => ({
                  ...p,
                  powerCount: Math.max(2, Number(e.target.value) || 2),
                }))
              }
            />
          </div>
          <div className={fieldStyles.field}>
            <label htmlFor="ai-brief-provs">Provinces</label>
            <input
              id="ai-brief-provs"
              type="number"
              min={6}
              max={120}
              value={brief.provinceCount}
              onChange={(e) =>
                setBrief((p) => ({
                  ...p,
                  provinceCount: Math.max(6, Number(e.target.value) || 12),
                }))
              }
            />
          </div>
          <div className={fieldStyles.field}>
            <label htmlFor="ai-brief-vcs">Win SCs</label>
            <input
              id="ai-brief-vcs"
              type="number"
              min={1}
              max={80}
              value={brief.victoryCenters}
              onChange={(e) =>
                setBrief((p) => ({
                  ...p,
                  victoryCenters: Math.max(1, Number(e.target.value) || 6),
                }))
              }
            />
          </div>
        </div>

        <div className={styles.rangeRow}>
          <div className={styles.rangeHeader}>
            <span>Target Generation Mode</span>
          </div>
          <select
            aria-label="Target Generation Mode"
            className={styles.selectInput}
            value={brief.workflow}
            onChange={(e) =>
              setBrief((p) => ({
                ...p,
                workflow: e.target.value as AiBriefParams['workflow'],
              }))
            }
          >
            <option value="mode-a">Mode A: Nodes + Edges JSON</option>
            <option value="mode-b">Mode B: Silhouette SVG + Dots</option>
            <option value="mode-c">Mode C: Silhouette + Edge-Locked</option>
            <option value="full-pack">Full 4-Layer Map Pack JSON</option>
          </select>
        </div>

        <div className={styles.row2}>
          <Button
            size="sm"
            variant="primary"
            data-testid="studio-ai-copy-brief-btn"
            onClick={() =>
              void copyText(
                buildParameterizedAiPrompt(brief, draft),
                'AI Map Brief',
              )
            }
          >
            <Copy size={13} />
            <span>Copy AI Prompt</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void copyText(cliCmd, 'Agent CLI Command')}
          >
            <Terminal size={13} />
            <span>Copy CLI Cmd</span>
          </Button>
        </div>

        {promptPreview && (
          <textarea
            readOnly
            rows={4}
            className={styles.pasteTextarea}
            value={promptPreview}
          />
        )}
      </div>

      <div className={styles.sectionCard}>
        <div className={fieldStyles.field}>
          <label htmlFor="ai-import-stage-select">
            File Stage to Import / Export
          </label>
          <select
            id="ai-import-stage-select"
            data-testid="studio-ai-import-stage-select"
            className={styles.selectInput}
            value={importStage}
            onChange={(e) => setImportStage(e.target.value as StudioStage)}
          >
            {IMPORT_STAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <StageImportCard
          draft={draft}
          stage={importStage}
          title="Import / Export Stage or Bundle"
          accept={
            importStage === 'borders'
              ? '.svg,.json,image/svg+xml,application/json'
              : '.json,application/json'
          }
          onCommitDraft={onCommitDraft}
          triggerToast={triggerToast}
        />

        <label className={styles.fileDropLabel}>
          <Upload size={13} />
          <span>Load Silhouette (SVG / PNG)</span>
          <input
            type="file"
            accept=".svg,.png,.jpg,.jpeg,image/svg+xml,image/png,image/jpeg"
            data-testid="studio-ai-upload-silhouette"
            className={styles.hiddenFileInput}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                void terrainBrush.loadSilhouetteFile(
                  file,
                  draft.manifest.viewBox,
                );
              }
              e.target.value = '';
            }}
          />
        </label>

        <div className={styles.row3}>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => runQuickBorders('graph-organic')}
          >
            <Sparkles size={12} />
            <span>Mode A</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => runQuickBorders('mask-auto-graph')}
          >
            <span>Mode B</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => runQuickBorders('mask-edge-locked')}
          >
            <span>Mode C</span>
          </Button>
        </div>
      </div>

      <div className={styles.sectionCard} data-testid="studio-ai-feedback-card">
        <h3 className={styles.sectionTitle}>
          AI Validator &amp; Border Feedback
        </h3>
        <div className={styles.statsGrid}>
          <div className={styles.statPill}>
            <span>DATC Errors</span>
            <strong>{activeReport.errors.length}</strong>
          </div>
          <div className={styles.statPill}>
            <span>Edge Fidelity</span>
            <strong>
              {fidelity.matchedEdgeCount}/{fidelity.canonicalEdgeCount}
            </strong>
          </div>
          <div className={styles.statPill}>
            <span>Missing Edges</span>
            <strong>{fidelity.missingBorders.length}</strong>
          </div>
          <div className={styles.statPill}>
            <span>Phantom Borders</span>
            <strong>{fidelity.phantomBorders.length}</strong>
          </div>
        </div>

        {activeReport.valid &&
        fidelity.missingBorders.length === 0 &&
        fidelity.phantomBorders.length === 0 ? (
          <div className={styles.validBanner}>
            <CheckCircle2 size={15} />
            <span>Ready for playtest &amp; publishing!</span>
          </div>
        ) : (
          <div className={styles.issueList}>
            {activeReport.errors.slice(0, 4).map((issue) => (
              <button
                key={`${issue.code}_${issue.provinceId ?? ''}_${issue.message}`}
                type="button"
                className={styles.issueBtn}
                data-severity="error"
                onClick={() => {
                  if (issue.provinceId) onSelectProvince(issue.provinceId);
                }}
              >
                <AlertCircle size={13} />
                <span>{issue.message}</span>
              </button>
            ))}
            {fidelity.phantomBorders.slice(0, 3).map(([a, b]) => (
              <div
                key={`ai_ph_${a}_${b}`}
                className={styles.issueBtn}
                data-severity="warning"
              >
                <AlertTriangle size={13} />
                <span>
                  Phantom: <strong>{a}</strong> &harr; <strong>{b}</strong>
                </span>
              </div>
            ))}
          </div>
        )}

        <div className={styles.row2}>
          <Button
            size="sm"
            variant="secondary"
            disabled={validating}
            onClick={onValidateServer}
          >
            <ShieldCheck size={13} />
            <span>{validating ? 'Checking...' : 'DATC Check'}</span>
          </Button>
          <Button
            size="sm"
            variant="primary"
            data-testid="studio-ai-copy-feedback-btn"
            onClick={() =>
              void copyText(
                buildAiFeedbackPrompt(draft, activeReport, fidelity),
                'AI Fix Feedback',
              )
            }
          >
            <Copy size={13} />
            <span>Copy AI Fix Prompt</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
