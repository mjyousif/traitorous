import { getAllPowers, getPowerMeta } from '../map/mapPackStore';
import type { Power, ProvinceInfo } from '../types/diplomacy';

/** Human-readable short name for a power (e.g. `"France"`). */
export function powerShortName(power: Power, mapId?: string): string {
  return getPowerMeta(power, mapId)?.shortName ?? power;
}

/** Human-readable short name for a power, or `"Neutral"` when unowned. */
export function powerShortNameOrNeutral(
  power: Power | null | undefined,
  mapId?: string,
): string {
  return power ? powerShortName(power, mapId) : 'Neutral';
}

/** Comma-separated short names for a list of powers, optionally joined before the last item. */
export function formatPowerList(
  powers: readonly Power[],
  mapId?: string,
  lastSeparator?: string,
): string {
  const names = powers.map((p) => powerShortName(p, mapId));
  if (!lastSeparator || names.length <= 1) return names.join(', ');
  if (names.length === 2) return `${names[0]} ${lastSeparator} ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} ${lastSeparator} ${names[names.length - 1]}`;
}

/** Three-letter uppercase power code (e.g. `"FRA"`, `"ENG"`). */
export function powerCode(power: Power, mapId?: string): string {
  return powerShortName(power, mapId).slice(0, 3).toUpperCase();
}

/** A power's color for lines and accents on the dark panels, where a dark one is lifted. */
export function accessiblePowerColor(power: Power, mapId?: string): string {
  return getPowerMeta(power, mapId).uiColor;
}

/**
 * Only the supply centers in `ownership`. The server also records who last stood in each land
 * province that is not a supply center (it only colors the map), and those never count.
 */
export function supplyCenterOwners(
  ownership: Record<string, Power>,
  provinces: Record<string, ProvinceInfo>,
): Record<string, Power> {
  const centers: Record<string, Power> = {};
  for (const [prov, power] of Object.entries(ownership)) {
    if (provinces[prov]?.is_supply_center) centers[prov] = power;
  }
  return centers;
}

export interface RankedPower {
  power: Power;
  scCount: number;
  unitCount: number;
  rank: number;
}

/**
 * Ranks powers based on supply centers (SC) descending, using unit count descending as tie-breaker.
 * Powers that are still tied receive the same numeric rank (1-7). `powers` is who is ranked
 * (the countries in play, when some sit out); ties keep its order.
 */
export function rankPowers(
  scCountByPower: Record<Power, number>,
  unitCountByPower: Record<Power, number>,
  powers: readonly Power[] = getAllPowers(),
): RankedPower[] {
  const sorted = [...powers].sort((a, b) => {
    const scDiff = (scCountByPower[b] || 0) - (scCountByPower[a] || 0);
    if (scDiff !== 0) return scDiff;
    const unitDiff = (unitCountByPower[b] || 0) - (unitCountByPower[a] || 0);
    if (unitDiff !== 0) return unitDiff;
    return powers.indexOf(a) - powers.indexOf(b);
  });

  const result: RankedPower[] = [];
  let currentRank = 1;

  for (let i = 0; i < sorted.length; i++) {
    const pwr = sorted[i];
    const sc = scCountByPower[pwr] || 0;
    const units = unitCountByPower[pwr] || 0;

    if (i > 0) {
      const prev = result[i - 1];
      if (sc === prev.scCount && units === prev.unitCount) {
        result.push({
          power: pwr,
          scCount: sc,
          unitCount: units,
          rank: prev.rank,
        });
        continue;
      }
      currentRank = i + 1;
    }

    result.push({
      power: pwr,
      scCount: sc,
      unitCount: units,
      rank: currentRank,
    });
  }

  return result;
}
