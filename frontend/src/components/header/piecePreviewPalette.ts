import { applySkinStyle, resolveSkin } from '../../map/mapSkins';
import type {
  CountryColors,
  MapTheme,
  SupplyPinDef,
} from '../../types/mapLook';
import type { LoadedMapPack } from '../../types/mapPack';
import { countryColors } from '../../utils/countryTones';
import type { Theme } from '../../utils/displayPrefs';

interface LabelInk {
  fill: string;
  stroke: string;
}

/** The colours of the sample board, as the map in that look has them. */
export interface PreviewPalette {
  land: string;
  sea: string;
  border: string;
  fillOpacity: number;
  /** Who holds the two sample provinces: Italy in Venice and Austria in Trieste. */
  owners: { venice: CountryColors; trieste: CountryColors };
  landLabel: LabelInk;
  seaLabel: LabelInk;
  fontFamily?: string;
  uppercase: boolean;
  /** Set when the look draws its supply centres as pins, not stars. */
  pin?: SupplyPinDef | null;
}

/** Shown while no map has loaded: Classic's colours. */
const PLAIN: Pick<
  MapTheme,
  'neutralFill' | 'seaFill' | 'defaultFillOpacity' | 'countryTones'
> &
  Partial<MapTheme> = {
  neutralFill: '#f4d7b5',
  seaFill: '#9ec5d6',
  defaultFillOpacity: 0.62,
};

/** The palette of the look that `mapLook`, or the theme without a pick, draws this map in. */
export function previewPalette(
  pack: LoadedMapPack | null,
  uiTheme: Theme,
  mapLook?: string | null,
): PreviewPalette {
  const style =
    pack &&
    applySkinStyle(
      pack.packStyle ?? pack.style,
      resolveSkin(pack.manifest, uiTheme, mapLook),
    );
  const theme = style?.theme ?? PLAIN;
  const names = { ...style?.typography.COAST };
  const seaNames = style?.typography.SEA;
  const powers = style?.powers ?? {};
  const [first, second] = Object.keys(powers);
  const owner = (power: string, stand: string | undefined, plain: string) =>
    countryColors(
      (powers[power] ?? powers[stand ?? ''])?.color ?? plain,
      theme.countryTones,
    );
  const sea = theme.seaBackdrop ?? theme.seaFill;
  return {
    land: theme.neutralFill,
    sea,
    border: theme.landBorders?.front[0].color ?? '#6b5a44',
    fillOpacity: theme.defaultFillOpacity,
    owners: {
      venice: owner('ITALY', first, '#94a445'),
      trieste: owner('AUSTRIA', second, '#cf6480'),
    },
    landLabel: {
      fill: names.color ?? '#2b2118',
      stroke: names.haloColor ?? 'rgba(255, 248, 235, 0.85)',
    },
    seaLabel: { fill: seaNames?.color ?? '#1f4a5c', stroke: sea },
    fontFamily: names.fontFamily ?? undefined,
    uppercase: names.supplyCenter?.uppercase ?? names.uppercase ?? false,
    pin: theme.supplyPin,
  };
}
