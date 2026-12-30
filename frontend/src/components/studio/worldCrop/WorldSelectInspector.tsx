import { Globe, Sparkles } from 'lucide-react';
import { findRegionStarterKit } from '../../../utils/studio/worldCrop/regionStarterPresets';
import {
  type GeoBBox,
  REGION_PRESETS,
} from '../../../utils/studio/worldCrop/types';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import fieldStyles from '../../ui/FormField.module.css';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { NumberInput } from '../inspectors/NumberInput';
import styles from './WorldCropWorkspace.module.css';
import type { WorldInteractionMode } from './WorldSelectorCanvas';

export interface WorldSelectInspectorProps {
  interactionMode: WorldInteractionMode;
  onChangeInteractionMode: (mode: WorldInteractionMode) => void;
  bbox: GeoBBox;
  onChangeBBox: (bbox: GeoBBox) => void;
  useStarterKit: boolean;
  onChangeUseStarterKit: (next: boolean) => void;
  canGenerate: boolean;
  loading: boolean;
  onGenerateSilhouette: () => void;
  onQuickStartPreset: (event: React.MouseEvent) => void;
  canReturnToSilhouette?: boolean;
  onReturnToSilhouette?: () => void;
}

export function WorldSelectInspector({
  interactionMode,
  onChangeInteractionMode,
  bbox,
  onChangeBBox,
  useStarterKit,
  onChangeUseStarterKit,
  canGenerate,
  loading,
  onGenerateSilhouette,
  onQuickStartPreset,
  canReturnToSilhouette = false,
  onReturnToSilhouette,
}: WorldSelectInspectorProps) {
  const activePreset = REGION_PRESETS.find(
    (p) =>
      p.bbox.minLon === bbox.minLon &&
      p.bbox.minLat === bbox.minLat &&
      p.bbox.maxLon === bbox.maxLon &&
      p.bbox.maxLat === bbox.maxLat,
  );
  const starterKit = activePreset
    ? findRegionStarterKit(activePreset.id)
    : undefined;
  const starterLandCount =
    starterKit?.provinces.filter((p) => p.type === 'land').length ?? 0;
  const starterSeaCount =
    starterKit?.provinces.filter((p) => p.type === 'sea').length ?? 0;
  const updateBBoxField = (key: keyof GeoBBox, next: number) =>
    onChangeBBox({ ...bbox, [key]: next });

  return (
    <div
      className={`${styles.inspectorBody} ${scrollbarStyles.thin}`}
      data-testid="world-crop-select-inspector"
    >
      <Card className={styles.card}>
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
          Drag the crop box or its handles to adjust. Drag outside (or hold{' '}
          <strong>Space</strong>) to pan, scroll to zoom toward your cursor, or
          switch to <strong>Select Map Region</strong> (or{' '}
          <strong>Shift</strong>-drag) to draw a new box.
        </p>
      </Card>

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
        {starterKit && (
          <label className={styles.toggleRow}>
            <input
              type="checkbox"
              checked={useStarterKit}
              data-testid="world-use-starter-kit"
              onChange={(e) => onChangeUseStarterKit(e.target.checked)}
            />
            <span>
              Pre-fill starter map ({starterLandCount} provinces,{' '}
              {starterSeaCount} seas, {starterKit.powers.length} nations)
            </span>
          </label>
        )}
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
        {starterKit && useStarterKit && (
          <Button
            size="sm"
            variant="secondary"
            fullWidth
            disabled={!canGenerate || loading}
            data-testid="world-quick-start-btn"
            onClick={onQuickStartPreset}
          >
            <Sparkles size={14} />
            <span>Quick Start in Studio</span>
          </Button>
        )}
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
