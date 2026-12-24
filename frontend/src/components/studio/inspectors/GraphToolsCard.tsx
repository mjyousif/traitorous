import {
  GitBranch,
  MapPin,
  Mountain,
  MousePointer,
  Sparkles,
  Trash2,
  Waves,
} from 'lucide-react';
import type { StudioTool } from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import styles from './StudioInspector.module.css';

export interface GraphToolsCardProps {
  tool: StudioTool;
  onChangeTool: (tool: StudioTool) => void;
  provinceCount: number;
  edgeCount: number;
  onGenerateEdges: () => void;
  onClearEdges: () => void;
}

export function GraphToolsCard({
  tool,
  onChangeTool,
  provinceCount,
  edgeCount,
  onGenerateEdges,
  onClearEdges,
}: GraphToolsCardProps) {
  return (
    <div className={styles.sectionCard}>
      <h3 className={styles.sectionTitle}>Graph Tools</h3>
      <div className={styles.toolGrid}>
        <button
          type="button"
          className={styles.toolBtn}
          data-active={tool === 'select'}
          data-testid="studio-tool-select"
          onClick={() => onChangeTool('select')}
        >
          <MousePointer size={13} />
          <span>Select</span>
        </button>
        <button
          type="button"
          className={styles.toolBtn}
          data-active={tool === 'add-land'}
          data-testid="studio-tool-add-land"
          onClick={() => onChangeTool('add-land')}
        >
          <MapPin size={13} />
          <span>+ Land</span>
        </button>
        <button
          type="button"
          className={styles.toolBtn}
          data-active={tool === 'add-sea'}
          data-testid="studio-tool-add-sea"
          onClick={() => onChangeTool('add-sea')}
        >
          <Waves size={13} />
          <span>+ Sea</span>
        </button>
        <button
          type="button"
          className={styles.toolBtn}
          data-active={tool === 'add-impassable'}
          data-testid="studio-tool-add-impassable"
          onClick={() => onChangeTool('add-impassable')}
        >
          <Mountain size={13} />
          <span>+ Peak</span>
        </button>
        <button
          type="button"
          className={styles.toolBtn}
          data-active={tool === 'draw-edge'}
          data-testid="studio-tool-draw-edge"
          onClick={() => onChangeTool('draw-edge')}
        >
          <GitBranch size={13} />
          <span>Connect</span>
        </button>
        <button
          type="button"
          className={styles.toolBtn}
          data-active={tool === 'delete'}
          data-danger="true"
          data-testid="studio-tool-delete"
          onClick={() => onChangeTool('delete')}
        >
          <Trash2 size={13} />
          <span>Delete</span>
        </button>
      </div>
      <div className={edgeCount > 0 ? styles.row2 : undefined}>
        <Button
          size="sm"
          variant="secondary"
          fullWidth
          disabled={provinceCount < 2}
          data-testid="studio-generate-edges-btn"
          onClick={onGenerateEdges}
        >
          <Sparkles size={13} />
          <span>Generate Edges</span>
        </Button>
        {edgeCount > 0 && (
          <Button
            size="sm"
            variant="ghost"
            fullWidth
            data-testid="studio-clear-edges-btn"
            onClick={onClearEdges}
          >
            <Trash2 size={13} />
            <span>Clear Edges</span>
          </Button>
        )}
      </div>
      <p className={styles.mutedHint}>
        Drag nodes to reposition, or connect provinces directly.
      </p>
    </div>
  );
}
