import { AlertTriangle, CheckCircle2, Shapes, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cx } from '../../../utils/cx';
import { auditBorderFidelity } from '../../../utils/studio/borderFidelity';
import { synthesizeBordersForDraft } from '../../../utils/studio/borderPipeline';
import type {
  BorderStylePreset,
  BorderWorkflowMode,
  StudioDraft,
} from '../../../utils/studio/studioTypes';
import { auditWorldLegality } from '../../../utils/studio/worldLegalityAudit';
import { Button } from '../../ui/Button';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import type { TerrainBrushController } from '../hooks/useTerrainBrush';
import { NaturalWorldCard } from './NaturalWorldCard';
import styles from './StudioInspector.module.css';
import { TerrainBrushCard } from './TerrainBrushCard';

export interface BordersInspectorProps {
  draft: StudioDraft;
  vertexEditMode: boolean;
  onToggleVertexEditMode: (active: boolean) => void;
  terrainBrush: TerrainBrushController;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
  triggerToast?: (msg: string) => void;
}

export function BordersInspector({
  draft,
  vertexEditMode,
  onToggleVertexEditMode,
  terrainBrush,
  onCommitDraft,
  triggerToast,
}: BordersInspectorProps) {
  const [workflowMode, setWorkflowMode] =
    useState<BorderWorkflowMode>('graph-organic');
  const [borderStyle, setBorderStyle] = useState<BorderStylePreset>('organic');
  const [coastRoughness, setCoastRoughness] = useState(0.6);
  const [inlandMeander, setInlandMeander] = useState(0.35);
  const [curveSmoothing, setCurveSmoothing] = useState(1);
  const [straightSeaLanes, setStraightSeaLanes] = useState(true);
  const [seed, setSeed] = useState(42);
  const [autoPlaceAnchors, setAutoPlaceAnchors] = useState(true);

  const fidelity = useMemo(
    () => auditBorderFidelity(draft.nodes, draft.edges, draft.geometry),
    [draft.nodes, draft.edges, draft.geometry],
  );
  const legalityIssues = useMemo(
    () => auditWorldLegality(draft.nodes, draft.geometry, draft.edges),
    [draft.nodes, draft.geometry, draft.edges],
  );

  const handleGenerate = () => {
    let toastSummary = '';
    onCommitDraft(
      (prev) => {
        const result = synthesizeBordersForDraft(
          prev,
          {
            workflowMode,
            style: borderStyle,
            smoothing: borderStyle === 'organic' ? 2 : 0,
            organicJitter: Math.max(coastRoughness, inlandMeander) * 0.25,
            coastRoughness,
            inlandMeander,
            curveSmoothing,
            straightSeaLanes,
            seed,
            autoPlaceAnchors,
          },
          terrainBrush.terrainMask,
        );
        toastSummary = result.summary;
        return {
          ...prev,
          nodes: result.nodes ?? prev.nodes,
          edges: result.edges ?? prev.edges,
          geometry: result.geometry,
          style: {
            ...prev.style,
            provinces: result.provinceStyles,
          },
        };
      },
      { recordUndo: true, syncEdges: workflowMode === 'mask-auto-graph' },
    );
    triggerToast?.(
      toastSummary ||
        `Synthesized ${Object.keys(draft.nodes.provinces).length} non-overlapping province polygons.`,
    );
  };

  const polyCount = Object.keys(draft.geometry.provinces).length;
  const coastPathCount = Object.values(draft.geometry.provinces).reduce(
    (sum, g) => sum + (g.coastPaths ? Object.keys(g.coastPaths).length : 0),
    0,
  );
  const isMaskedMode = workflowMode !== 'graph-organic';

  return (
    <div
      className={cx(styles.inspectorBody, scrollbarStyles.thin)}
      data-testid="studio-borders-inspector"
    >
      <NaturalWorldCard
        onCommitDraft={onCommitDraft}
        triggerToast={triggerToast}
      />

      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Border Workflow &amp; Generator</h3>
        <p className={styles.mutedHint}>
          Choose Graph-First (nodes &amp; curved edges), Geography-First
          (silhouette &rarr; auto-graph), or Edge-Locked hybrid subdivision.
        </p>

        <div className={styles.rangeRow}>
          <div className={styles.rangeHeader}>
            <span>Workflow Mode</span>
          </div>
          <select
            aria-label="Workflow Mode"
            data-testid="studio-border-mode-select"
            className={styles.selectInput}
            value={workflowMode}
            onChange={(e) => {
              const next = e.target.value as BorderWorkflowMode;
              setWorkflowMode(next);
              if (next === 'graph-organic') terrainBrush.setBrushMode('none');
            }}
          >
            <option value="graph-organic">Mode A: Graph-First Organic</option>
            <option value="mask-auto-graph">
              Mode B: Silhouette &rarr; Auto-Graph
            </option>
            <option value="mask-edge-locked">
              Mode C: Silhouette + Edge-Locked
            </option>
          </select>
        </div>

        {workflowMode === 'graph-organic' && (
          <div className={styles.rangeRow}>
            <div className={styles.rangeHeader}>
              <span>Border Algorithm</span>
            </div>
            <select
              aria-label="Border Algorithm"
              data-testid="studio-border-style-select"
              className={styles.selectInput}
              value={borderStyle}
              onChange={(e) =>
                setBorderStyle(e.target.value as BorderStylePreset)
              }
            >
              <option value="organic">Organic</option>
              <option value="classic">Voronoi</option>
            </select>
          </div>
        )}

        {(isMaskedMode || borderStyle !== 'classic') && (
          <>
            <div className={styles.rangeRow}>
              <div className={styles.rangeHeader}>
                <span>Coastline Roughness</span>
                <strong>{Math.round(coastRoughness * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={coastRoughness}
                onChange={(e) => setCoastRoughness(Number(e.target.value))}
              />
            </div>

            <div className={styles.rangeRow}>
              <div className={styles.rangeHeader}>
                <span>Inland Meander</span>
                <strong>{Math.round(inlandMeander * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0}
                max={0.9}
                step={0.05}
                value={inlandMeander}
                onChange={(e) => setInlandMeander(Number(e.target.value))}
              />
            </div>

            <div className={styles.rangeRow}>
              <div className={styles.rangeHeader}>
                <span>Curve Smoothing</span>
                <strong>{curveSmoothing}</strong>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={1}
                value={curveSmoothing}
                onChange={(e) => setCurveSmoothing(Number(e.target.value))}
              />
            </div>

            <label className={styles.checkboxRow}>
              <span>Keep sea lanes straight</span>
              <input
                type="checkbox"
                checked={straightSeaLanes}
                onChange={(e) => setStraightSeaLanes(e.target.checked)}
              />
            </label>
          </>
        )}

        <div className={styles.rangeRow}>
          <div className={styles.rangeHeader}>
            <span>Terrain Seed</span>
            <strong>#{seed}</strong>
          </div>
          <input
            type="range"
            min={1}
            max={99}
            step={1}
            value={seed}
            onChange={(e) => setSeed(Number(e.target.value))}
          />
        </div>

        <label className={styles.checkboxRow}>
          <span>Auto-place anchors &amp; labels (Polylabel)</span>
          <input
            type="checkbox"
            checked={autoPlaceAnchors}
            onChange={(e) => setAutoPlaceAnchors(e.target.checked)}
          />
        </label>

        <Button
          variant="primary"
          fullWidth
          data-testid="studio-generate-borders-btn"
          onClick={handleGenerate}
        >
          <Sparkles size={15} />
          <span>
            {workflowMode === 'mask-auto-graph'
              ? 'Subdivide Silhouette & Infer Graph'
              : workflowMode === 'mask-edge-locked'
                ? 'Subdivide Silhouette (Edge-Locked)'
                : 'Generate Borders from Graph'}
          </span>
        </Button>
      </div>

      {isMaskedMode && (
        <TerrainBrushCard
          draft={draft}
          brush={terrainBrush}
          viewBox={draft.manifest.viewBox}
        />
      )}

      <div className={styles.sectionCard} data-testid="studio-border-fidelity">
        <h3 className={styles.sectionTitle}>Canonical Border Fidelity</h3>
        {fidelity.missingBorders.length === 0 &&
        fidelity.phantomBorders.length === 0 &&
        legalityIssues.length === 0 ? (
          <div className={styles.validBanner}>
            <CheckCircle2 size={15} />
            <span>
              100% Legal &amp; Faithful ({fidelity.matchedEdgeCount}/
              {fidelity.canonicalEdgeCount} edges)
            </span>
          </div>
        ) : (
          <div className={styles.issueList}>
            {legalityIssues.slice(0, 5).map((issue) => (
              <div
                key={`leg_${issue.code}_${issue.provinceId}`}
                className={styles.issueBtn}
                data-severity="warning"
              >
                <AlertTriangle size={13} />
                <span>{issue.detail}</span>
              </div>
            ))}
            {fidelity.missingBorders.slice(0, 5).map(([a, b]) => (
              <div
                key={`miss_${a}_${b}`}
                className={styles.issueBtn}
                data-severity="warning"
              >
                <AlertTriangle size={13} />
                <span>
                  Missing border: <strong>{a}</strong> &harr;{' '}
                  <strong>{b}</strong> (canonical edge doesn&apos;t touch)
                </span>
              </div>
            ))}
            {fidelity.phantomBorders.slice(0, 5).map(([a, b]) => (
              <div
                key={`phan_${a}_${b}`}
                className={styles.issueBtn}
                data-severity="warning"
              >
                <AlertTriangle size={13} />
                <span>
                  Phantom border: <strong>{a}</strong> &harr;{' '}
                  <strong>{b}</strong> (polygons touch without an edge)
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Manual Vertex Refinement</h3>
        <p className={styles.mutedHint}>
          Enable vertex handles on the canvas to drag shared corners.
          Neighboring provinces snap together automatically.
        </p>
        <Button
          variant={vertexEditMode ? 'primary' : 'secondary'}
          fullWidth
          data-testid="studio-toggle-vertex-edit"
          onClick={() => onToggleVertexEditMode(!vertexEditMode)}
        >
          <Shapes size={15} />
          <span>
            {vertexEditMode
              ? 'Editing Shared Vertices'
              : 'Edit Vertices on Canvas'}
          </span>
        </Button>
      </div>

      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Geometry Summary</h3>
        <div className={styles.statsGrid}>
          <div className={styles.statPill}>
            <span>Polygons</span>
            <strong>{polyCount}</strong>
          </div>
          <div className={styles.statPill}>
            <span>Impassable Shapes</span>
            <strong>{draft.geometry.impassableShapes.length}</strong>
          </div>
          <div className={styles.statPill}>
            <span>Split Coast Paths</span>
            <strong>{coastPathCount}</strong>
          </div>
        </div>
      </div>
    </div>
  );
}
