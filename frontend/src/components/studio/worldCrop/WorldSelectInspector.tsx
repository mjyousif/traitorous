import { Globe } from 'lucide-react';
import {
  type GeoBBox,
  REGION_PRESETS,
} from '../../../utils/studio/worldCrop/types';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import fieldStyles from '../../ui/FormField.module.css';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { NumberInput } from '../inspectors/NumberInput';
import styles from './WorldCropWorkspace.module.css';

export interface WorldSelectInspectorProps {
  bbox: GeoBBox;
  onChangeBBox: (bbox: GeoBBox) => void;
  canGenerate: boolean;
  loading: boolean;
  onGenerateSilhouette: () => void;
  canReturnToSilhouette?: boolean;
  onReturnToSilhouette?: () => void;
}

export function WorldSelectInspector({
  bbox,
  onChangeBBox,
  canGenerate,
  loading,
  onGenerateSilhouette,
  canReturnToSilhouette = false,
  onReturnToSilhouette,
}: WorldSelectInspectorProps) {
  const updateBBoxField = (key: keyof GeoBBox, next: number) =>
    onChangeBBox({ ...bbox, [key]: next });

  return (
    <div
      className={`${styles.inspectorBody} ${scrollbarStyles.thin}`}
      data-testid="world-crop-select-inspector"
    >
      <Card className={styles.card}>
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
          <div className={fieldStyles.field}>
            <label htmlFor="world-min-lon">Min Lon</label>
            <NumberInput
              id="world-min-lon"
              min={-180}
              max={180}
              step={0.5}
              value={bbox.minLon}
              onCommit={(next) => updateBBoxField('minLon', next)}
            />
          </div>
          <div className={fieldStyles.field}>
            <label htmlFor="world-max-lon">Max Lon</label>
            <NumberInput
              id="world-max-lon"
              min={-180}
              max={180}
              step={0.5}
              value={bbox.maxLon}
              onCommit={(next) => updateBBoxField('maxLon', next)}
            />
          </div>
          <div className={fieldStyles.field}>
            <label htmlFor="world-min-lat">Min Lat</label>
            <NumberInput
              id="world-min-lat"
              min={-85}
              max={85}
              step={0.5}
              value={bbox.minLat}
              onCommit={(next) => updateBBoxField('minLat', next)}
            />
          </div>
          <div className={fieldStyles.field}>
            <label htmlFor="world-max-lat">Max Lat</label>
            <NumberInput
              id="world-max-lat"
              min={-85}
              max={85}
              step={0.5}
              value={bbox.maxLat}
              onCommit={(next) => updateBBoxField('maxLat', next)}
            />
          </div>
        </div>
      </Card>

      <Card className={styles.card}>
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
      </Card>
    </div>
  );
}
