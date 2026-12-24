import type { StudioDraft } from '../../../utils/studio/studioTypes';
import styles from './StudioInspector.module.css';

export interface ThemePaletteCardProps {
  draft: StudioDraft;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: {
      recordUndo?: boolean;
      syncEdges?: boolean;
      coalesceKey?: string;
    },
  ) => void;
}

export function ThemePaletteCard({
  draft,
  onCommitDraft,
}: ThemePaletteCardProps) {
  const { theme } = draft.style;
  return (
    <div className={styles.sectionCard}>
      <h3 className={styles.sectionTitle}>Map Theme Palette</h3>
      <div className={styles.colorField}>
        <span>Off-Map (Here Be Dragons)</span>
        <input
          type="color"
          aria-label="Off-Map (Here Be Dragons)"
          className={styles.colorInput}
          value={theme.voidFill ?? '#2c2926'}
          onChange={(e) =>
            onCommitDraft(
              (prev) => ({
                ...prev,
                style: {
                  ...prev.style,
                  theme: { ...prev.style.theme, voidFill: e.target.value },
                },
              }),
              { coalesceKey: 'theme-void' },
            )
          }
        />
      </div>
      <div className={styles.colorField}>
        <span>Sea Color</span>
        <input
          type="color"
          aria-label="Sea Color"
          className={styles.colorInput}
          value={theme.seaFill}
          onChange={(e) =>
            onCommitDraft(
              (prev) => ({
                ...prev,
                style: {
                  ...prev.style,
                  theme: { ...prev.style.theme, seaFill: e.target.value },
                },
              }),
              { coalesceKey: 'theme-sea' },
            )
          }
        />
      </div>
      <div className={styles.colorField}>
        <span>Neutral Land Color</span>
        <input
          type="color"
          aria-label="Neutral Land Color"
          className={styles.colorInput}
          value={theme.neutralFill}
          onChange={(e) =>
            onCommitDraft(
              (prev) => ({
                ...prev,
                style: {
                  ...prev.style,
                  theme: {
                    ...prev.style.theme,
                    neutralFill: e.target.value,
                    parchment: e.target.value,
                  },
                },
              }),
              { coalesceKey: 'theme-neutral' },
            )
          }
        />
      </div>
      <div className={styles.colorField}>
        <span>Land Border Stroke</span>
        <input
          type="color"
          aria-label="Land Border Stroke"
          className={styles.colorInput}
          value={theme.borderColor ?? '#2f2a24'}
          onChange={(e) =>
            onCommitDraft(
              (prev) => ({
                ...prev,
                style: {
                  ...prev.style,
                  theme: { ...prev.style.theme, borderColor: e.target.value },
                },
              }),
              { coalesceKey: 'theme-border' },
            )
          }
        />
      </div>
      <div className={styles.rangeRow}>
        <div className={styles.rangeHeader}>
          <span>Nation Fill Opacity</span>
          <strong>{Math.round(theme.defaultFillOpacity * 100)}%</strong>
        </div>
        <input
          type="range"
          min={0.1}
          max={1}
          step={0.05}
          value={theme.defaultFillOpacity}
          onChange={(e) =>
            onCommitDraft(
              (prev) => ({
                ...prev,
                style: {
                  ...prev.style,
                  theme: {
                    ...prev.style.theme,
                    defaultFillOpacity: Number(e.target.value),
                  },
                },
              }),
              { coalesceKey: 'theme-fill-opacity' },
            )
          }
        />
      </div>
    </div>
  );
}
