import type { ProvinceInfo } from '../types/diplomacy';
import type { TerritoryNames } from '../utils/displayPrefs';

/** The abbreviation shown for a territory: its province code in capitals ("BUD", "MAO"). */
export function provinceAbbreviation(code: string): string {
  return code.toUpperCase();
}

/** Each abbreviated table, mapped back to the server's table it was made from. */
const sourceTables = new WeakMap<
  Record<string, ProvinceInfo>,
  Record<string, ProvinceInfo>
>();
const abbreviatedCache = new WeakMap<
  Record<string, ProvinceInfo>,
  Record<string, ProvinceInfo>
>();

/**
 * The province table as this player wants names shown. With `abbreviated`, every
 * `name` becomes the province code, so everything that reads names through it
 * (map labels, order panel, press links) follows the setting. The same input
 * always returns the same object, so memoised children stay put.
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
  sourceTables.set(shown, provinces);
  return shown;
}

/** True for a table `withTerritoryNames` made with abbreviations. */
export function showsAbbreviations(
  provinces: Record<string, ProvinceInfo>,
): boolean {
  return sourceTables.has(provinces);
}

/** The table with full names: the server's own, even when given the abbreviated copy. */
export function withFullNames(
  provinces: Record<string, ProvinceInfo>,
): Record<string, ProvinceInfo> {
  return sourceTables.get(provinces) ?? provinces;
}
