import { useOptionalMapPack } from '../../map/mapPackStore';
import { themeSkin } from '../../map/mapSkins';
import type { MapSkin, StyleLayer } from '../../types/mapPack';
import { countryColors } from '../../utils/countryTones';
import type { DisplayPrefs } from '../../utils/displayPrefs';
import { availableThemes } from '../../utils/themeFlags';
import styles from './DisplaySettings.module.css';
import { PictureOptionTiles } from './UnitMarkTiles';

/** The tile that saves no pick. A look's id cannot start with `@`. */
const MATCH_THEME = '@theme';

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
 * The looks of the map on screen, as picture tiles: any of them goes with any theme, and the
 * first tile follows the theme. A map with fewer than two looks has nothing to choose, so the
 * group is left out.
 */
export function MapLookSettings({
  prefs,
  aeroThemeEnabled,
  onChange,
}: {
  prefs: DisplayPrefs;
  aeroThemeEnabled: boolean;
  onChange: (change: Partial<DisplayPrefs>) => void;
}) {
  const pack = useOptionalMapPack();
  if (!pack) return null;
  // A look made for a theme that is switched off is not offered, but a saved pick of it stays.
  const themes: string[] = availableThemes(aeroThemeEnabled);
  const looks = (pack.manifest.skins ?? []).filter(
    ({ id, themes: madeFor = [] }) =>
      id === prefs.mapLook ||
      madeFor.length === 0 ||
      madeFor.some((theme) => themes.includes(theme)),
  );
  if (looks.length < 2) return null;
  const matching = themeSkin(pack.manifest, prefs.theme);
  const picked = looks.find((look) => look.id === prefs.mapLook);
  const tile = (value: string, label: string, look: MapSkin) => ({
    value,
    label,
    preview: <MapLookPreview look={look} base={pack.packStyle ?? pack.style} />,
  });
  return (
    <fieldset
      className={styles.displaySettingsGroup}
      data-testid="map-look-settings"
    >
      <legend>Map style</legend>
      <PictureOptionTiles
        name="display-map-look"
        value={picked?.id ?? MATCH_THEME}
        testIdPrefix="display-map-look"
        onChange={(id) => onChange({ mapLook: id === MATCH_THEME ? null : id })}
        tiles={[
          tile(MATCH_THEME, 'Match theme', matching ?? looks[0]),
          ...looks.map((look) => tile(look.id, look.name, look)),
        ]}
      />
    </fieldset>
  );
}
