import { DEFAULT_AUTO_SKIN_ID } from '../../../map/autoMapSkins';
import { resolveSkin } from '../../../map/mapSkins';
import type { MapSkin, StyleLayer } from '../../../types/mapPack';
import { countryColors } from '../../../utils/countryTones';
import { cx } from '../../../utils/cx';
import type { StudioDraft } from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import cardStyles from './MapStylesCard.module.css';
import styles from './StudioInspector.module.css';

const SAMPLE_LANDS = [
  'M-70 -32H-18L-26 -8L-12 14L-24 32H-70Z',
  'M-18 -32H28L20 -12L30 4L-12 14L-26 -8Z',
  'M-12 14L30 4L44 32H-24Z',
];

function StudioLookPreview({
  look,
  base,
}: {
  look: MapSkin;
  base: StyleLayer;
}) {
  const theme = { ...base.theme, ...look.style?.theme };
  const powers = Object.keys(base.powers).slice(0, SAMPLE_LANDS.length);
  return (
    <svg
      className={cardStyles.preview}
      viewBox="-70 -32 140 64"
      aria-hidden="true"
      data-studio-look={look.id}
    >
      <rect
        x="-70"
        y="-32"
        width="140"
        height="64"
        fill={theme.seaBackdrop ?? theme.seaFill}
      />
      {powers.map((power, i) => {
        const { fillColor, edgeColor } = countryColors(
          base.powers[power].color,
          theme.countryTones,
        );
        return (
          <g key={power}>
            <path d={SAMPLE_LANDS[i]} fill={theme.neutralFill} />
            <path
              d={SAMPLE_LANDS[i]}
              fill={fillColor}
              fillOpacity={theme.defaultFillOpacity}
              stroke={edgeColor}
              strokeWidth="2"
            />
          </g>
        );
      })}
    </svg>
  );
}

export interface MapStylesCardProps {
  draft: StudioDraft;
  previewSkinId: string | null;
  onSelectPreviewSkin: (skinId: string) => void;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: {
      recordUndo?: boolean;
      syncEdges?: boolean;
      coalesceKey?: string;
    },
  ) => void;
}

export function MapStylesCard({
  draft,
  previewSkinId,
  onSelectPreviewSkin,
  onCommitDraft,
}: MapStylesCardProps) {
  const skins = draft.manifest.skins ?? [];
  if (skins.length < 2) return null;

  const activePreviewId =
    resolveSkin(draft.manifest, previewSkinId)?.id ??
    draft.manifest.defaultSkin ??
    skins[0].id;
  const defaultSkinId = draft.manifest.defaultSkin ?? DEFAULT_AUTO_SKIN_ID;

  return (
    <div className={styles.sectionCard} data-testid="studio-map-styles-card">
      <h3 className={styles.sectionTitle}>Map Styles</h3>
      <p className={styles.mutedHint}>
        Nation colors apply across all styles. Classic Palette below customizes
        the Classic look.
      </p>

      <div className={cardStyles.grid}>
        {skins.map((look) => {
          const isActive = look.id === activePreviewId;
          const isDefault = look.id === defaultSkinId;
          return (
            <Button
              key={look.id}
              variant="secondary"
              size="sm"
              className={cx(cardStyles.tile)}
              data-active={isActive}
              data-testid={`studio-style-tile-${look.id}`}
              aria-pressed={isActive}
              onClick={() => onSelectPreviewSkin(look.id)}
            >
              <div className={cardStyles.previewWrap}>
                <StudioLookPreview look={look} base={draft.style} />
                {isDefault && (
                  <span className={cardStyles.defaultBadge}>Default</span>
                )}
              </div>
              <span className={cardStyles.tileLabel}>{look.name}</span>
            </Button>
          );
        })}
      </div>

      <label className={cardStyles.defaultRow}>
        <span className={cardStyles.defaultLabel}>
          Default style for players
        </span>
        <select
          aria-label="Default style for players"
          data-testid="studio-default-style-select"
          className={cardStyles.defaultSelect}
          value={defaultSkinId}
          onChange={(e) => {
            const nextDefault = e.target.value;
            onSelectPreviewSkin(nextDefault);
            onCommitDraft((prev) => ({
              ...prev,
              manifest: { ...prev.manifest, defaultSkin: nextDefault },
            }));
          }}
        >
          {skins.map((look) => (
            <option key={look.id} value={look.id}>
              {look.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
