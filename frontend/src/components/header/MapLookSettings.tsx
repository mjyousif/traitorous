import { useOptionalMapPack } from '../../map/mapPackStore';
import { resolveSkin } from '../../map/mapSkins';
import type { MapSkin, StyleLayer } from '../../types/mapPack';
import { countryColors } from '../../utils/countryTones';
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

/**
 * The looks of the map on screen, as picture tiles, starting on the map's default. A look goes
 * with any theme. A map with fewer than two has nothing to choose, so the group is left out.
 */
export function MapLookSettings({
  prefs,
  onChange,
}: {
  prefs: DisplayPrefs;
  onChange: (change: Partial<DisplayPrefs>) => void;
}) {
  const pack = useOptionalMapPack();
  const looks = pack?.manifest.skins ?? [];
  if (!pack || looks.length < 2) return null;
  return (
    <fieldset
      className={styles.displaySettingsGroup}
      data-testid="map-look-settings"
    >
      <legend>Map style</legend>
      <PictureOptionTiles
        name="display-map-look"
        value={resolveSkin(pack.manifest, prefs.mapLook)?.id ?? looks[0].id}
        testIdPrefix="display-map-look"
        onChange={(mapLook) => onChange({ mapLook })}
        tiles={looks.map((look) => ({
          value: look.id,
          label: look.name,
          preview: (
            <MapLookPreview look={look} base={pack.packStyle ?? pack.style} />
          ),
        }))}
      />
    </fieldset>
  );
}
