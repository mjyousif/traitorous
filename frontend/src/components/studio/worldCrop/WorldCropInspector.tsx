import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Download,
  Globe,
  Link2,
  MousePointer2,
  PlusCircle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  type CroppedSilhouette,
  type GeoBBox,
  type GeoProjectionKind,
  type NaturalEarthResolution,
  REGION_PRESETS,
  type SilhouetteEdge,
  type SilhouetteNode,
  type SilhouetteNodeType,
} from '../../../utils/studio/worldCrop/types';
import { Button } from '../../ui/Button';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { SegmentedControl } from '../../ui/SegmentedControl';
import type {
  ReferenceUnderlays,
  SilhouetteAuthorTool,
} from './SilhouetteAuthorCanvas';
import styles from './WorldCropWorkspace.module.css';
import type { WorldInteractionMode } from './WorldSelectorCanvas';

export interface WorldCropInspectorProps {
  phase: 'select' | 'author';
  // Phase: select
  interactionMode: WorldInteractionMode;
  onChangeInteractionMode: (mode: WorldInteractionMode) => void;
  resolution: NaturalEarthResolution;
  onChangeResolution: (res: NaturalEarthResolution) => void;
  projection: GeoProjectionKind;
  onChangeProjection: (proj: GeoProjectionKind) => void;
  bbox: GeoBBox;
  onChangeBBox: (bbox: GeoBBox) => void;
  maxVertices: number;
  onChangeMaxVertices: (maxVertices: number) => void;
  canGenerate: boolean;
  loading: boolean;
  onGenerateSilhouette: () => void;
  // Phase: author
  silhouette: CroppedSilhouette | null;
  tool: SilhouetteAuthorTool;
  onChangeTool: (tool: SilhouetteAuthorTool) => void;
  underlays: ReferenceUnderlays;
  onToggleUnderlay: (key: keyof ReferenceUnderlays) => void;
  onAcceptImpassableHints: () => void;
  nodes: SilhouetteNode[];
  edges: SilhouetteEdge[];
  selectedNode: SilhouetteNode | null;
  onUpdateNodeType: (id: string, type: SilhouetteNodeType) => void;
  onToggleSupplyCenter: (id: string) => void;
  onRenameNode: (oldId: string, newId: string) => void;
  onDeleteNode: (id: string) => void;
  onBackToWorldMap: () => void;
  onDownloadJson: () => void;
  onDownloadSvg: () => void;
  onCopyJson: () => void;
  onSendToStudio?: () => void;
  canSendToStudio?: boolean;
}

const TOOL_OPTIONS: {
  id: SilhouetteAuthorTool;
  label: string;
  icon: typeof MousePointer2;
}[] = [
  { id: 'select', label: 'Select', icon: MousePointer2 },
  { id: 'place-node', label: 'Add Node', icon: PlusCircle },
  { id: 'draw-edge', label: 'Draw Edge', icon: Link2 },
  { id: 'delete', label: 'Delete', icon: Trash2 },
];

export function WorldCropInspector({
  phase,
  interactionMode,
  onChangeInteractionMode,
  resolution,
  onChangeResolution,
  projection,
  onChangeProjection,
  bbox,
  onChangeBBox,
  maxVertices,
  onChangeMaxVertices,
  canGenerate,
  loading,
  onGenerateSilhouette,
  silhouette,
  tool,
  onChangeTool,
  underlays,
  onToggleUnderlay,
  onAcceptImpassableHints,
  nodes,
  edges,
  selectedNode,
  onUpdateNodeType,
  onToggleSupplyCenter,
  onRenameNode,
  onDeleteNode,
  onBackToWorldMap,
  onDownloadJson,
  onDownloadSvg,
  onCopyJson,
  onSendToStudio,
  canSendToStudio = false,
}: WorldCropInspectorProps) {
  const updateBBoxField = (key: keyof GeoBBox, raw: string) => {
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    onChangeBBox({ ...bbox, [key]: val });
  };

  if (phase === 'select') {
    return (
      <div
        className={`${styles.inspectorBody} ${scrollbarStyles.thin}`}
        data-testid="world-crop-select-inspector"
      >
        <section className={styles.card}>
          <h3 className={styles.cardTitle}>World Interaction</h3>
          <SegmentedControl
            semantics="toggle"
            tone="gold"
            ariaLabel="World map interaction mode"
            value={interactionMode}
            onChange={onChangeInteractionMode}
            options={[
              { value: 'pan', label: 'Pan Map' },
              { value: 'select-region', label: 'Select Map Region' },
            ]}
          />
          <p className={styles.hintText}>
            Toggle <strong>Select Map Region</strong> to lock panning and drag a
            bounding box anywhere on the Natural Earth vector world map.
          </p>
        </section>

        <section className={styles.card}>
          <h3 className={styles.cardTitle}>Region Presets</h3>
          <div className={styles.presetGrid}>
            {REGION_PRESETS.map((preset) => {
              const active =
                preset.bbox.minLon === bbox.minLon &&
                preset.bbox.minLat === bbox.minLat &&
                preset.bbox.maxLon === bbox.maxLon &&
                preset.bbox.maxLat === bbox.maxLat;
              return (
                <Button
                  key={preset.id}
                  size="sm"
                  variant={active ? 'secondary' : 'ghost'}
                  aria-pressed={active}
                  data-testid={`world-preset-${preset.id}`}
                  onClick={() => onChangeBBox({ ...preset.bbox })}
                >
                  {preset.label}
                </Button>
              );
            })}
          </div>
          <div className={styles.grid2}>
            <label className={styles.field}>
              <span>Min Lon</span>
              <input
                type="number"
                className={styles.input}
                min={-180}
                max={180}
                step={0.5}
                value={bbox.minLon}
                onChange={(e) => updateBBoxField('minLon', e.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span>Max Lon</span>
              <input
                type="number"
                className={styles.input}
                min={-180}
                max={180}
                step={0.5}
                value={bbox.maxLon}
                onChange={(e) => updateBBoxField('maxLon', e.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span>Min Lat</span>
              <input
                type="number"
                className={styles.input}
                min={-85}
                max={85}
                step={0.5}
                value={bbox.minLat}
                onChange={(e) => updateBBoxField('minLat', e.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span>Max Lat</span>
              <input
                type="number"
                className={styles.input}
                min={-85}
                max={85}
                step={0.5}
                value={bbox.maxLat}
                onChange={(e) => updateBBoxField('maxLat', e.target.value)}
              />
            </label>
          </div>
        </section>

        <section className={styles.card}>
          <h3 className={styles.cardTitle}>Silhouette Pipeline</h3>
          <label className={styles.field}>
            <span>Natural Earth Detail</span>
            <select
              className={styles.select}
              data-testid="world-resolution-select"
              value={resolution}
              onChange={(e) =>
                onChangeResolution(e.target.value as NaturalEarthResolution)
              }
            >
              <option value="110m">1:110m (Fast preview)</option>
              <option value="50m">1:50m (Higher detail)</option>
            </select>
          </label>
          <label className={styles.field}>
            <span>Local Projection</span>
            <select
              className={styles.select}
              data-testid="world-projection-select"
              value={projection}
              onChange={(e) =>
                onChangeProjection(e.target.value as GeoProjectionKind)
              }
            >
              <option value="albers">Albers Equal Area (recommended)</option>
              <option value="equirectangular">
                Equirectangular (cos-corrected)
              </option>
            </select>
          </label>
          <div className={styles.rangeRow}>
            <div className={styles.rangeHeader}>
              <span>Vertex Budget</span>
              <strong>{maxVertices.toLocaleString()}</strong>
            </div>
            <input
              type="range"
              min={600}
              max={10000}
              step={200}
              value={maxVertices}
              onChange={(e) => onChangeMaxVertices(Number(e.target.value))}
            />
          </div>
          <Button
            variant="primary"
            fullWidth
            disabled={!canGenerate || loading}
            data-testid="world-generate-silhouette-btn"
            onClick={onGenerateSilhouette}
          >
            <Globe size={14} />
            <span>
              {loading ? 'Loading vector data…' : 'Generate Silhouette'}
            </span>
          </Button>
        </section>
      </div>
    );
  }

  const scCount = nodes.filter(
    (n) => n.type === 'land' && n.is_supply_center,
  ).length;
  const hintCount = silhouette?.impassableHints.length ?? 0;

  return (
    <div
      className={`${styles.inspectorBody} ${scrollbarStyles.thin}`}
      data-testid="world-crop-author-inspector"
    >
      <section className={styles.card}>
        <h3 className={styles.cardTitle}>Authoring Tools</h3>
        <div className={styles.presetGrid}>
          {TOOL_OPTIONS.map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              size="sm"
              variant={tool === id ? 'primary' : 'secondary'}
              aria-pressed={tool === id}
              data-testid={`silhouette-tool-${id}`}
              onClick={() => onChangeTool(id)}
            >
              <Icon size={12} />
              <span>{label}</span>
            </Button>
          ))}
        </div>
        <p className={styles.hintText}>
          Clicking in <strong>Add Node</strong> auto-classifies points as{' '}
          <code>land</code> or <code>sea</code> against the clipped land mask.
          Crossing edges are blocked automatically.
        </p>
        <div className={styles.statsRow}>
          <div className={styles.statBox}>
            <span className={styles.statValue}>{nodes.length}</span>
            <span className={styles.statLabel}>Nodes</span>
          </div>
          <div className={styles.statBox}>
            <span className={styles.statValue}>{scCount}</span>
            <span className={styles.statLabel}>SCs</span>
          </div>
          <div className={styles.statBox}>
            <span className={styles.statValue}>{edges.length}</span>
            <span className={styles.statLabel}>Edges</span>
          </div>
        </div>
      </section>

      <section className={styles.card}>
        <h3 className={styles.cardTitle}>Reference Underlays</h3>
        {(
          [
            ['rivers', 'Rivers (Natural Earth)'],
            ['borders', 'Country Borders (admin_0)'],
            ['glaciated', `Impassable Hints (Mtns/Ice/Deserts: ${hintCount})`],
            ['voronoi', 'Voronoi Province Preview'],
          ] as [keyof ReferenceUnderlays, string][]
        ).map(([key, label]) => (
          <div key={key} className={styles.checkboxRow}>
            <label className={styles.checkboxLabel}>
              <input
                type="checkbox"
                checked={underlays[key]}
                data-testid={`silhouette-underlay-${key}`}
                onChange={() => onToggleUnderlay(key)}
              />
              <span>{label}</span>
            </label>
          </div>
        ))}
        {hintCount > 0 && (
          <Button
            size="sm"
            variant="secondary"
            fullWidth
            data-testid="silhouette-accept-hints-btn"
            onClick={onAcceptImpassableHints}
          >
            <Sparkles size={13} />
            <span>Accept Hints as Impassable</span>
          </Button>
        )}
      </section>

      {selectedNode && (
        <section
          className={styles.card}
          data-testid="silhouette-selected-node-card"
        >
          <h3 className={styles.cardTitle}>Selected Node: {selectedNode.id}</h3>
          <div className={styles.grid2}>
            <label className={styles.field}>
              <span>Node ID</span>
              <input
                type="text"
                className={styles.input}
                value={selectedNode.id}
                maxLength={12}
                data-testid="silhouette-node-id-input"
                onChange={(e) =>
                  onRenameNode(selectedNode.id, e.target.value.toUpperCase())
                }
              />
            </label>
            <label className={styles.field}>
              <span>Terrain Type</span>
              <select
                className={styles.select}
                data-testid="silhouette-node-type-select"
                value={selectedNode.type}
                onChange={(e) =>
                  onUpdateNodeType(
                    selectedNode.id,
                    e.target.value as SilhouetteNodeType,
                  )
                }
              >
                <option value="land">land</option>
                <option value="sea">sea</option>
                <option value="impassable">impassable</option>
              </select>
            </label>
          </div>
          {selectedNode.type === 'land' && (
            <label className={styles.checkboxLabel}>
              <input
                type="checkbox"
                checked={selectedNode.is_supply_center}
                data-testid="silhouette-node-sc-checkbox"
                onChange={() => onToggleSupplyCenter(selectedNode.id)}
              />
              <span>Supply Center</span>
            </label>
          )}
          <Button
            size="sm"
            variant="danger-soft"
            data-testid="silhouette-delete-node-btn"
            onClick={() => onDeleteNode(selectedNode.id)}
          >
            <Trash2 size={13} />
            <span>Delete Node</span>
          </Button>
        </section>
      )}

      <section className={styles.card}>
        <h3 className={styles.cardTitle}>Export &amp; Handoff</h3>
        {onSendToStudio && (
          <Button
            size="sm"
            variant="primary"
            fullWidth
            disabled={!canSendToStudio}
            data-testid="silhouette-send-to-studio-btn"
            onClick={onSendToStudio}
          >
            <span>Send to Studio Draft</span>
            <ArrowRight size={13} />
          </Button>
        )}
        <div className={styles.grid2}>
          <Button
            size="sm"
            variant="secondary"
            data-testid="silhouette-export-json-btn"
            onClick={onDownloadJson}
          >
            <Download size={13} />
            <span>JSON</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            data-testid="silhouette-export-svg-btn"
            onClick={onDownloadSvg}
          >
            <Download size={13} />
            <span>SVG</span>
          </Button>
        </div>
        <Button
          size="sm"
          variant="ghost"
          fullWidth
          data-testid="silhouette-copy-json-btn"
          onClick={onCopyJson}
        >
          <Copy size={13} />
          <span>Copy JSON Contract</span>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          fullWidth
          data-testid="silhouette-back-btn"
          onClick={onBackToWorldMap}
        >
          <ArrowLeft size={13} />
          <span>Back to World Map</span>
        </Button>
      </section>
    </div>
  );
}
