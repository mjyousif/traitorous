import { Upload } from 'lucide-react';
import {
  type GeoBBox,
  REGION_PRESETS,
} from '../../../utils/studio/worldCrop/types';
import historyStyles from '../../macro/HistoryTurnPanel.module.css';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { CollapsibleSection } from '../../ui/CollapsibleSection';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import styles from './WorldCropWorkspace.module.css';

export interface WorldSelectInspectorProps {
  bbox: GeoBBox;
  onSelectPreset: (bbox: GeoBBox) => void;
  onUploadImage?: () => void;
}

export function WorldSelectInspector({
  bbox,
  onSelectPreset,
  onUploadImage,
}: WorldSelectInspectorProps) {
  const selectedPresetId =
    REGION_PRESETS.find(
      (preset) =>
        preset.bbox.minLon === bbox.minLon &&
        preset.bbox.minLat === bbox.minLat &&
        preset.bbox.maxLon === bbox.maxLon &&
        preset.bbox.maxLat === bbox.maxLat,
    )?.id ?? null;

  return (
    <div
      className={`${historyStyles.historyScrollPanel} ${scrollbarStyles.thin}`}
      data-testid="world-crop-select-inspector"
    >
      {onUploadImage && (
        <CollapsibleSection
          title="Custom Map Image"
          collapsible={false}
          className={`${historyStyles.historyCollapsibleSection} ${styles.presetSection}`}
          headerClassName={historyStyles.historySectionHeader}
        >
          <Button
            size="sm"
            variant="secondary"
            fullWidth
            data-testid="world-upload-image-btn"
            onClick={onUploadImage}
          >
            <Upload size={13} aria-hidden="true" />
            Upload PNG / JPEG
          </Button>
        </CollapsibleSection>
      )}
      <CollapsibleSection
        title="Region Presets"
        collapsible={false}
        className={`${historyStyles.historyCollapsibleSection} ${styles.presetSection}`}
        headerClassName={historyStyles.historySectionHeader}
      >
        <div
          className={historyStyles.historyEntries}
          role="group"
          aria-label="Region presets"
        >
          {REGION_PRESETS.map((preset) => {
            const active = selectedPresetId === preset.id;
            return (
              <Card
                key={preset.id}
                selected={active}
                density="list"
                className={styles.presetCard}
              >
                <button
                  type="button"
                  className={historyStyles.historyEntryBtn}
                  data-testid={`world-preset-${preset.id}`}
                  data-selected={active ? 'true' : undefined}
                  aria-pressed={active}
                  onClick={() => onSelectPreset({ ...preset.bbox })}
                >
                  <div className={historyStyles.historyEntryTop}>
                    <span className={historyStyles.historyEntryUnit}>
                      <span>{preset.label}</span>
                    </span>
                  </div>
                  <div className={historyStyles.historyEntryDetail}>
                    {preset.description}
                  </div>
                </button>
              </Card>
            );
          })}
        </div>
      </CollapsibleSection>
    </div>
  );
}
