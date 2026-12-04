import { AlertTriangle, CheckCircle2, Shapes, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cx } from '../../../utils/cx';
import { auditBorderFidelity } from '../../../utils/studio/borderFidelity';
import { generateBordersFromGraph } from '../../../utils/studio/polygonGenerator';
import type {
  BorderStylePreset,
  StudioDraft,
} from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { StageImportCard } from './StageImportCard';
import styles from './StudioInspector.module.css';

export interface BordersInspectorProps {
  draft: StudioDraft;
  vertexEditMode: boolean;
  onToggleVertexEditMode: (active: boolean) => void;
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
  onCommitDraft,
  triggerToast,
}: BordersInspectorProps) {
  const [borderStyle, setBorderStyle] = useState<BorderStylePreset>('dual');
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

  const handleGenerate = () => {
    onCommitDraft((prev) => {
      const result = generateBordersFromGraph(
        prev.nodes,
        prev.nodePositions,
        prev.style.provinces,
        prev.manifest.viewBox,
        {
          style: borderStyle,
          smoothing:
            borderStyle === 'atlas'
              ? 3
              : borderStyle === 'dual' || borderStyle === 'fractal'
                ? 2
                : 0,
          organicJitter: Math.max(coastRoughness, inlandMeander) * 0.25,
          coastRoughness,
          inlandMeander,
          curveSmoothing,
          straightSeaLanes,
          seed,
          autoPlaceAnchors,
        },
        prev.edges,
      );
      return {
        ...prev,
        geometry: result.geometry,
        style: {
          ...prev.style,
          provinces: result.provinceStyles,
        },
      };
    });
    triggerToast?.(
      `Synthesized ${Object.keys(draft.nodes.provinces).length} non-overlapping province polygons.`,
    );
  };

  const polyCount = Object.keys(draft.geometry.provinces).length;
  const coastPathCount = Object.values(draft.geometry.provinces).reduce(
    (sum, g) => sum + (g.coastPaths ? Object.keys(g.coastPaths).length : 0),
    0,
  );

  return (
    <div
      className={cx(styles.inspectorBody, scrollbarStyles.thin)}
      data-testid="studio-borders-inspector"
    >
      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Procedural Border Generator</h3>
        <p className={styles.mutedHint}>
          Generates a gap-free polygon partition with terrain-aware coastlines,
          meandering inland borders, and Chaikin-smoothed curves.
        </p>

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
            <option value="dual">Canonical Organic (Recommended)</option>
            <option value="fractal">Noisy Fractal (Voronoi)</option>
            <option value="atlas">Fantasy Atlas (Organic fBm)</option>
            <option value="classic">Classic Polygonal (Voronoi)</option>
          </select>
        </div>

        {borderStyle !== 'classic' && (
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
          <span>Generate Borders from Graph</span>
        </Button>
      </div>

      <div className={styles.sectionCard} data-testid="studio-border-fidelity">
        <h3 className={styles.sectionTitle}>Canonical Border Fidelity</h3>
        {fidelity.missingBorders.length === 0 &&
        fidelity.phantomBorders.length === 0 ? (
          <div className={styles.validBanner}>
            <CheckCircle2 size={15} />
            <span>
              100% Canonical Fidelity ({fidelity.matchedEdgeCount}/
              {fidelity.canonicalEdgeCount} edges)
            </span>
          </div>
        ) : (
          <div className={styles.issueList}>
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

      <StageImportCard
        draft={draft}
        stage="borders"
        title="Upload / Paste SVG or Geometry"
        accept=".svg,.json,image/svg+xml,application/json"
        hint="Import labeled <path>/<polygon> vectors from an `.svg` (using id or data-province) or a `geometry.json` file."
        onCommitDraft={onCommitDraft}
        triggerToast={triggerToast}
      />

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
