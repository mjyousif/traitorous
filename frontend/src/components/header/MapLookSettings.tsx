import { useOptionalMapPack } from '../../map/mapPackStore';
import { resolveSkin, skinsForTheme } from '../../map/mapSkins';
import type { MapSkin, StyleLayer } from '../../types/mapPack';
import type { DisplayPrefs } from '../../utils/displayPrefs';
import styles from './DisplaySettings.module.css';
import { PictureOptionTiles } from './UnitMarkTiles';

/** Three neighbouring lands on a coast, one for each sample power. */
const SAMPLE_LANDS = [
  'M-70 -32H-18L-26 -8L-12 14L-24 32H-70Z',
  'M-18 -32H28L20 -12L30 4L-12 14L-26 -8Z',
  'M-12 14L30 4L44 32H-24Z',
];

/** A thumbnail of a look: its sea, and the lands of the map's first powers in its colours. */
function MapLookPreview({ look, base }: { look: MapSkin; base: StyleLayer }) {
  const theme = { ...base.theme, ...look.style?.theme };
  const powers = Object.keys(base.powers).slice(0, SAMPLE_LANDS.length);
  return (
    <svg
      className={styles.displayOptionPreview}
      viewBox="-70 -32 140 64"
      aria-hidden="true"
      data-map-look={look.id}
    >
      <rect
        x="-70"
        y="-32"
        width="140"
        height="64"
        fill={theme.seaBackdrop ?? theme.seaFill}
      />
      {powers.map((power, i) => {
        const colors = {
          ...base.powers[power],
          ...look.style?.powers?.[power],
        };
        return (
          <g key={power}>
            <path d={SAMPLE_LANDS[i]} fill={theme.neutralFill} />
            <path
              d={SAMPLE_LANDS[i]}
              fill={colors.fillColor}
              fillOpacity={colors.fillOpacity ?? theme.defaultFillOpacity}
              stroke={colors.washColor ?? colors.fillColor}
              strokeWidth="2"
            />
          </g>
        );
      })}
    </svg>
  );
}

/**
 * The map looks the player's theme offers for the map on screen, as picture tiles. A theme with
 * one look has nothing to choose, so the group is left out.
 */
export function MapLookSettings({
  prefs,
  onChange,
}: {
  prefs: DisplayPrefs;
  onChange: (change: Partial<DisplayPrefs>) => void;
}) {
  const pack = useOptionalMapPack();
  if (!pack) return null;
  const looks = skinsForTheme(pack.manifest, prefs.theme);
  const shown = resolveSkin(pack.manifest, prefs.theme, prefs.mapLook);
  if (looks.length < 2 || !shown) return null;
  return (
    <fieldset
      className={styles.displaySettingsGroup}
      data-testid="map-look-settings"
    >
      <legend>Map</legend>
      <PictureOptionTiles
        name="display-map-look"
        value={shown.id}
        testIdPrefix="display-map-look"
        // The theme's own look is saved as no choice, so it follows the theme.
        onChange={(id) => onChange({ mapLook: id === looks[0].id ? null : id })}
        tiles={looks.map((look) => ({
          value: look.id,
          label: look.name,
          preview: <MapLookPreview look={look} base={pack.style} />,
        }))}
      />
    </fieldset>
  );
}
