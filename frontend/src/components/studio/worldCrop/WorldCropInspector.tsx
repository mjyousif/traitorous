import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Download,
  MousePointer2,
  PlusCircle,
  Redo2,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  CroppedSilhouette,
  GeoBBox,
  NaturalEarthResolution,
  SilhouetteNode,
  SilhouetteNodeType,
} from '../../../utils/studio/worldCrop/types';
import { Button } from '../../ui/Button';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import type {
  ReferenceUnderlays,
  SilhouetteAuthorTool,
} from './SilhouetteAuthorCanvas';
import styles from './WorldCropWorkspace.module.css';
import { WorldSelectInspector } from './WorldSelectInspector';
import type { WorldInteractionMode } from './WorldSelectorCanvas';

export interface WorldCropInspectorProps {
  phase: 'select' | 'author';
  // Phase: select
  interactionMode: WorldInteractionMode;
  onChangeInteractionMode: (mode: WorldInteractionMode) => void;
  resolution: NaturalEarthResolution;
  onChangeResolution: (res: NaturalEarthResolution) => void;
  bbox: GeoBBox;
  onChangeBBox: (bbox: GeoBBox) => void;
  useStarterKit: boolean;
  onChangeUseStarterKit: (next: boolean) => void;
  maxVertices: number;
  onChangeMaxVertices: (maxVertices: number) => void;
  canGenerate: boolean;
  loading: boolean;
  authorLoading?: boolean;
  onGenerateSilhouette: () => void;
  onQuickStartPreset: (event: React.MouseEvent) => void;
  canReturnToSilhouette?: boolean;
  onReturnToSilhouette?: () => void;
  // Phase: author
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  silhouette: CroppedSilhouette | null;
  tool: SilhouetteAuthorTool;
  onChangeTool: (tool: SilhouetteAuthorTool) => void;
  underlays: ReferenceUnderlays;
  onToggleUnderlay: (key: keyof ReferenceUnderlays) => void;
  onAcceptImpassableHints: () => void;
  nodes: SilhouetteNode[];
  selectedNode: SilhouetteNode | null;
  onUpdateNodeType: (id: string, type: SilhouetteNodeType) => void;
  onToggleSupplyCenter: (id: string) => void;
  onRenameNode: (oldId: string, newId: string) => void;
  onDeleteNode: (id: string) => void;
  onBackToWorldMap: () => void;
  onDownloadJson: () => void;
  onDownloadSvg: () => void;
  onCopyJson: () => void;
  onSendToStudio?: (event: React.MouseEvent) => void;
  canSendToStudio?: boolean;
}

const TOOL_OPTIONS: {
  id: SilhouetteAuthorTool;
  label: string;
  icon: typeof MousePointer2;
}[] = [
  { id: 'select', label: 'Select', icon: MousePointer2 },
  { id: 'place-node', label: 'Add Node', icon: PlusCircle },
  { id: 'delete', label: 'Delete', icon: Trash2 },
];

export function WorldCropInspector({
  phase,
  interactionMode,
  onChangeInteractionMode,
  resolution,
  onChangeResolution,
  bbox,
  onChangeBBox,
  useStarterKit,
  onChangeUseStarterKit,
  maxVertices,
  onChangeMaxVertices,
  canGenerate,
  loading,
  authorLoading = false,
  onGenerateSilhouette,
  onQuickStartPreset,
  canReturnToSilhouette,
  onReturnToSilhouette,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  silhouette,
  tool,
  onChangeTool,
  underlays,
  onToggleUnderlay,
  onAcceptImpassableHints,
  nodes,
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
  const [draftNodeId, setDraftNodeId] = useState(selectedNode?.id ?? '');
  useEffect(() => {
    setDraftNodeId(selectedNode?.id ?? '');
  }, [selectedNode?.id]);

  if (phase === 'select') {
    return (
      <WorldSelectInspector
        interactionMode={interactionMode}
        onChangeInteractionMode={onChangeInteractionMode}
        bbox={bbox}
        onChangeBBox={onChangeBBox}
        useStarterKit={useStarterKit}
        onChangeUseStarterKit={onChangeUseStarterKit}
        canGenerate={canGenerate}
        loading={loading}
        onGenerateSilhouette={onGenerateSilhouette}
        onQuickStartPreset={onQuickStartPreset}
        canReturnToSilhouette={canReturnToSilhouette}
        onReturnToSilhouette={onReturnToSilhouette}
      />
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
          Click in <strong>Add Node</strong> to place <code>land</code> or{' '}
          <code>sea</code> nodes. Borders and initial adjacency edges are
          generated automatically when you continue to Studio.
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
        </div>
        <div className={styles.grid2}>
          <Button
            size="sm"
            variant="ghost"
            fullWidth
            disabled={!canUndo}
            data-testid="silhouette-undo-btn"
            onClick={onUndo}
          >
            <Undo2 size={12} />
            <span>Undo</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            fullWidth
            disabled={!canRedo}
            data-testid="silhouette-redo-btn"
            onClick={onRedo}
          >
            <Redo2 size={12} />
            <span>Redo</span>
          </Button>
        </div>
      </section>

      <section className={styles.card}>
        <h3 className={styles.cardTitle}>Coastline Detail</h3>
        <label className={styles.field}>
          <span>Natural Earth Detail</span>
          <select
            className={styles.select}
            data-testid="world-resolution-select"
            value={resolution}
            disabled={authorLoading}
            onChange={(e) =>
              onChangeResolution(e.target.value as NaturalEarthResolution)
            }
          >
            <option value="110m">1:110m (Simple)</option>
            <option value="50m">1:50m (Balanced)</option>
            <option value="10m">1:10m (Highest detail)</option>
          </select>
        </label>
        {authorLoading && (
          <p className={styles.hintText}>Loading 1:{resolution} vector data…</p>
        )}
        <div className={styles.rangeRow}>
          <div className={styles.rangeHeader}>
            <span>Vertex Budget</span>
            <strong>
              {silhouette
                ? `${silhouette.vertexCount.toLocaleString()} / `
                : ''}
              {maxVertices.toLocaleString()}
            </strong>
          </div>
          <input
            type="range"
            min={600}
            max={20000}
            step={200}
            value={maxVertices}
            onChange={(e) => onChangeMaxVertices(Number(e.target.value))}
          />
        </div>
      </section>

      <section className={styles.card}>
        <h3 className={styles.cardTitle}>Reference Underlays</h3>
        {(
          [
            ['rivers', 'Rivers (Natural Earth)'],
            ['borders', 'Country Borders (admin_0)'],
            ['admin1', 'State / Province Borders (admin_1)'],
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
                value={draftNodeId}
                maxLength={12}
                data-testid="silhouette-node-id-input"
                onChange={(e) => setDraftNodeId(e.target.value.toUpperCase())}
                onBlur={() => {
                  const trimmed = draftNodeId.trim().toUpperCase();
                  if (!trimmed) {
                    setDraftNodeId(selectedNode.id);
                    return;
                  }
                  if (trimmed !== selectedNode.id) {
                    onRenameNode(selectedNode.id, trimmed);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  }
                }}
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
            <span>Continue to Studio</span>
            <ArrowRight size={13} />
          </Button>
        )}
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
        <details data-testid="silhouette-dev-export-details">
          <summary className={styles.hintText}>Developer Export</summary>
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
        </details>
      </section>
    </div>
  );
}
