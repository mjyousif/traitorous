import {
  type GeoBBox,
  REGION_PRESETS,
} from '../../../utils/studio/worldCrop/types';
import historyStyles from '../../macro/HistoryTurnPanel.module.css';
import { Card } from '../../ui/Card';
import { CollapsibleSection } from '../../ui/CollapsibleSection';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import styles from './WorldCropWorkspace.module.css';

export interface WorldSelectInspectorProps {
  bbox: GeoBBox;
  onSelectPreset: (bbox: GeoBBox) => void;
}

export function WorldSelectInspector({
  bbox,
  onSelectPreset,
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
