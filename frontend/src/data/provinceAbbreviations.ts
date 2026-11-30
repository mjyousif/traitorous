import type { ProvinceInfo } from '../types/diplomacy';
import type { TerritoryNames } from '../utils/displayPrefs';

/**
 * Three-letter territory abbreviations, always in capitals. Most match the
 * province code; the seas whose common abbreviation differs from the code
 * (`LYO` is shown as `GOL`, `MAO` as `MID`, and so on) are listed explicitly.
 */
const ABBREVIATION_OVERRIDES: Record<string, string> = {
  LYO: 'GOL',
  MAO: 'MID',
  NAO: 'NAT',
  NWG: 'NRG',
  TYS: 'TYN',
};

/** The upper-case abbreviation shown for a province code. */
export function provinceAbbreviation(code: string): string {
  const upper = code.toUpperCase();
  return ABBREVIATION_OVERRIDES[upper] ?? upper;
}

const abbreviatedTables = new WeakSet<Record<string, ProvinceInfo>>();
const abbreviatedCache = new WeakMap<
  Record<string, ProvinceInfo>,
  Record<string, ProvinceInfo>
>();

/**
 * The province table as this player wants names shown. With `abbreviated`, every
 * `name` becomes its upper-case abbreviation, so everything that reads names
 * through it (map labels, order panel, press links) follows the setting. The
 * same input always returns the same object, so memoised children stay put.
 */
export function withTerritoryNames(
  provinces: Record<string, ProvinceInfo>,
  mode: TerritoryNames,
): Record<string, ProvinceInfo> {
  if (mode === 'full') return provinces;
  const cached = abbreviatedCache.get(provinces);
  if (cached) return cached;
  const shown: Record<string, ProvinceInfo> = {};
  for (const [code, info] of Object.entries(provinces)) {
    shown[code] = { ...info, name: provinceAbbreviation(code) };
  }
  abbreviatedCache.set(provinces, shown);
  abbreviatedTables.add(shown);
  return shown;
}

/** True for a table `withTerritoryNames` made with abbreviations. */
export function showsAbbreviations(
  provinces: Record<string, ProvinceInfo>,
): boolean {
  return abbreviatedTables.has(provinces);
}

/** Full sea names, which the province table may have replaced with abbreviations. */
export const SEA_FULL_NAMES: Record<string, string> = {
  ADR: 'Adriatic Sea',
  AEG: 'Aegean Sea',
  BAL: 'Baltic Sea',
  BAR: 'Barents Sea',
  BLA: 'Black Sea',
  BOT: 'Gulf of Bothnia',
  EAS: 'Eastern Mediterranean',
  ENG: 'English Channel',
  HEL: 'Helgoland Bight',
  ION: 'Ionian Sea',
  IRI: 'Irish Sea',
  LYO: 'Gulf of Lyon',
  MAO: 'Mid-Atlantic Ocean',
  NAO: 'North Atlantic Ocean',
  NTH: 'North Sea',
  NWG: 'Norwegian Sea',
  SKA: 'Skagerrak',
  TYS: 'Tyrrhenian Sea',
  WES: 'Western Mediterranean',
};

/** Which sea each `<text id>` in the shared sea-name SVG labels. */
export const SEA_NAME_TEXT_IDS: Record<string, string> = {
  'WEST-MEDITERRANEAN': 'WES',
  'Gulf-of-Lyon': 'LYO',
  'MID-ATLANTIC': 'MAO',
  'Tyrhennian-Sea': 'TYS',
  'ADRIATIC-SEA': 'ADR',
  'IONIAN-SEA': 'ION',
  'AEGEAN-SEA': 'AEG',
  'EAST-MED': 'EAS',
  'BLACK-SEA': 'BLA',
  'BALTIC-SEA': 'BAL',
  SKA: 'SKA',
  'BARENTS-SEA': 'BAR',
  'Gulf-of-Bothnia': 'BOT',
  'Helgoland-Bight': 'HEL',
  'IRISH-SEA': 'IRI',
  'ENGLISH-CHANNEL': 'ENG',
  'North-Sea': 'NTH',
  'N.-ATLANTIC': 'NAO',
  'Norwegian-Sea': 'NWG',
};
