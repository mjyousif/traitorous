import { Eye } from 'lucide-react';
import { cx } from '../../../utils/cx';
import type {
  StudioDraft,
  StudioLayerVisibility,
  StudioReferenceUnderlayVisibility,
} from '../../../utils/studio/studioTypes';
import displayStyles from '../../header/DisplaySettings.module.css';
import historyStyles from '../../macro/HistoryTurnPanel.module.css';
import { CollapsibleSection } from '../../ui/CollapsibleSection';
import styles from './StudioInspector.module.css';

export interface CoastlineDetailCardProps {
  draft: StudioDraft;
  underlays: StudioReferenceUnderlayVisibility;
  onToggleUnderlay: (key: keyof StudioReferenceUnderlayVisibility) => void;
  layers?: StudioLayerVisibility;
  onToggleLayer?: (key: keyof StudioLayerVisibility) => void;
  onCommitDraft?: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: {
      recordUndo?: boolean;
      syncEdges?: boolean;
      coalesceKey?: string;
    },
  ) => void;
  isLast?: boolean;
  triggerToast?: (msg: string) => void;
}

export function CoastlineDetailCard({
  draft,
  underlays,
  onToggleUnderlay,
  layers,
  onToggleLayer,
  isLast = false,
}: CoastlineDetailCardProps) {
  const hasLockedSilhouette = Boolean(
    draft.lockedSilhouette && draft.lockedSilhouette.landPolygons.length > 0,
  );

  if (!hasLockedSilhouette && !(layers && onToggleLayer)) return null;

  return (
    <CollapsibleSection
      title="Map Layers & Guides"
      icon={
        <span className={styles.sectionTitleIcon} aria-hidden="true">
          <Eye size={14} />
        </span>
      }
      className={cx(
        historyStyles.historyCollapsibleSection,
        styles.step2Section,
        isLast && styles.lastSection,
      )}
      headerClassName={cx(
        historyStyles.historySectionHeader,
        styles.step2SectionHeader,
      )}
      data-testid="studio-coastline-detail-card"
    >
      <div className={styles.sectionCardInner}>
        <div className={styles.guidesGrid}>
          {hasLockedSilhouette && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <span className={styles.mutedHint}>Guides</span>
              {(
                [
                  ['coastline', 'Coastline'],
                  ['borders', 'Countries'],
                  ['admin1', 'States / Admin'],
                  ['rivers', 'Rivers'],
                ] as [keyof StudioReferenceUnderlayVisibility, string][]
              ).map(([key, label]) => (
                <label key={key} className={displayStyles.nativeControlRow}>
                  <input
                    type="checkbox"
                    className={displayStyles.nativeControlInput}
                    checked={underlays[key]}
                    data-testid={`studio-border-guide-${key}`}
                    onChange={() => onToggleUnderlay(key)}
                  />
                  <span className={displayStyles.displayOptionText}>
                    <span className={displayStyles.displayOptionName}>
                      {label}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
          {layers && onToggleLayer && (
            <div
              style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}
              data-testid="studio-layer-hud"
            >
              <span className={styles.mutedHint}>Layers</span>
              {(
                [
                  ['borders', 'Borders'],
                  ['graph', 'Graph'],
                  ['markers', 'Markers'],
                  ['labels', 'Labels'],
                ] as [keyof StudioLayerVisibility, string][]
              ).map(([key, label]) => (
                <label key={key} className={displayStyles.nativeControlRow}>
                  <input
                    type="checkbox"
                    className={displayStyles.nativeControlInput}
                    checked={layers[key]}
                    data-testid={`studio-layer-toggle-${key}`}
                    onChange={() => onToggleLayer(key)}
                  />
                  <span className={displayStyles.displayOptionText}>
                    <span className={displayStyles.displayOptionName}>
                      {label}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
    </CollapsibleSection>
  );
}
