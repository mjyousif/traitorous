import { Globe } from 'lucide-react';
import {
  type GeoBBox,
  REGION_PRESETS,
} from '../../../utils/studio/worldCrop/types';
import { Button } from '../../ui/Button';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { SegmentedControl } from '../../ui/SegmentedControl';
import styles from './WorldCropWorkspace.module.css';
import type { WorldInteractionMode } from './WorldSelectorCanvas';

export interface WorldSelectInspectorProps {
  interactionMode: WorldInteractionMode;
  onChangeInteractionMode: (mode: WorldInteractionMode) => void;
  bbox: GeoBBox;
  onChangeBBox: (bbox: GeoBBox) => void;
  canGenerate: boolean;
  loading: boolean;
  onGenerateSilhouette: () => void;
  canReturnToSilhouette?: boolean;
  onReturnToSilhouette?: () => void;
}

export function WorldSelectInspector({
  interactionMode,
  onChangeInteractionMode,
  bbox,
  onChangeBBox,
  canGenerate,
  loading,
  onGenerateSilhouette,
  canReturnToSilhouette = false,
  onReturnToSilhouette,
}: WorldSelectInspectorProps) {
  const updateBBoxField = (key: keyof GeoBBox, raw: string) => {
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    onChangeBBox({ ...bbox, [key]: val });
  };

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
        <h3 className={styles.cardTitle}>Crop Preview</h3>
        <p className={styles.hintText}>
          World map previews at <strong>1:50m</strong>. Switch coastline detail
          (1:110m / 1:50m / 1:10m) and vertex budget after generating the
          silhouette.
        </p>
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
        {canReturnToSilhouette && onReturnToSilhouette && (
          <Button
            size="sm"
            variant="secondary"
            fullWidth
            data-testid="world-return-silhouette-btn"
            onClick={onReturnToSilhouette}
          >
            <span>Return to Current Silhouette</span>
          </Button>
        )}
      </section>
    </div>
  );
}
