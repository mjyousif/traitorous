import type { Power, ProvinceInfo } from '../types/diplomacy';

/**
 * Who a province is drawn for, as the backend's `displayed_owners` colours a board: its owner in
 * `ownership`, else its home power for land nobody has claimed (and for home centres too while no
 * ownership is known yet). A country the match leaves out (`GameRules.inactive_powers`) has no
 * home land: it draws neutral until a playing country claims it (#750).
 */
export function displayedOwner(
  prov: string,
  info: ProvinceInfo | undefined,
  ownership: Record<string, Power> | undefined,
  hasOwnershipData: boolean,
  inactive: readonly Power[] = [],
): Power | null {
  const owner = ownership?.[prov];
  if (owner) return owner;
  const home = info?.home_power;
  if (!home || inactive.includes(home)) return null;
  if (info.type === 'SEA' || info.type === 'IMPASSABLE') return null;
  if (info.is_supply_center && hasOwnershipData) return null;
  return home;
}
