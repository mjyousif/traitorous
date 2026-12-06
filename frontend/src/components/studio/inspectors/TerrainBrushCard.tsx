import { Eraser, Mountain, Move, Trees, Upload, Waves } from 'lucide-react';
import type { MapViewBox } from '../../../types/mapPack';
import type {
  StudioDraft,
  TerrainBrushMode,
} from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import type { TerrainBrushController } from '../hooks/useTerrainBrush';
import styles from './StudioInspector.module.css';

export interface TerrainBrushCardProps {
  draft: StudioDraft;
  brush: TerrainBrushController;
  viewBox: MapViewBox;
}

const BRUSH_OPTIONS: {
  id: TerrainBrushMode;
  label: string;
  icon: typeof Move;
}[] = [
  { id: 'none', label: 'Pan', icon: Move },
  { id: 'land', label: 'Land', icon: Trees },
  { id: 'sea', label: 'Sea', icon: Waves },
  { id: 'impassable', label: 'Peak', icon: Mountain },
];

export function TerrainBrushCard({
  draft,
  brush,
  viewBox,
}: TerrainBrushCardProps) {
  return (
    <div className={styles.sectionCard} data-testid="studio-terrain-brush-card">
      <div className={styles.rangeHeader}>
        <h3 className={styles.sectionTitle}>Terrain Silhouette Mask</h3>
        <span
          className={styles.brushStatusPill}
          data-ready={String(Boolean(brush.terrainMask))}
        >
          {brush.terrainMask ? 'Mask ready' : 'Seed from borders'}
        </span>
      </div>
      <p className={styles.mutedHint}>
        Paint Land, Sea, or Impassable directly on the map or upload a
        silhouette SVG/PNG (`#00ff00` Land, `#0000ff` Sea, `#ff0000` Peak).
      </p>

      <div
        className={styles.toolGrid}
        style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}
      >
        {BRUSH_OPTIONS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            className={styles.toolBtn}
            data-testid={`studio-brush-${id}`}
            data-active={brush.brushMode === id}
            onClick={() => brush.setBrushMode(id)}
          >
            <Icon size={13} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className={styles.rangeRow}>
        <div className={styles.rangeHeader}>
          <span>Brush Size</span>
          <strong>{brush.brushRadius}px</strong>
        </div>
        <input
          type="range"
          min={12}
          max={100}
          step={4}
          value={brush.brushRadius}
          onChange={(e) => brush.setBrushRadius(Number(e.target.value))}
        />
      </div>

      <label className={styles.checkboxRow}>
        <span>Show mask overlay on canvas</span>
        <input
          type="checkbox"
          checked={brush.showMaskOverlay}
          onChange={(e) => brush.setShowMaskOverlay(e.target.checked)}
        />
      </label>

      <div className={styles.row2}>
        <Button
          size="sm"
          variant="secondary"
          data-testid="studio-mask-from-borders"
          onClick={() => brush.initFromGeometry(draft)}
        >
          <span>From Borders</span>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          data-testid="studio-mask-clear-sea"
          onClick={() => brush.clearMask(draft, 0)}
        >
          <Eraser size={13} />
          <span>Clear Ocean</span>
        </Button>
      </div>

      <label className={styles.fileDropLabel}>
        <Upload size={13} />
        <span>Upload Silhouette (SVG / PNG)</span>
        <input
          type="file"
          accept=".svg,.png,.jpg,.jpeg,image/svg+xml,image/png,image/jpeg"
          data-testid="studio-upload-silhouette"
          className={styles.hiddenFileInput}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void brush.loadSilhouetteFile(file, viewBox);
            e.target.value = '';
          }}
        />
      </label>
    </div>
  );
}
