import type { BoardPreview, Power } from '../types/diplomacy';
import type { NodeLayer } from '../types/mapPack';

/**
 * The board a new game on a map starts with, as a mini map draws it: every power's home land in
 * its colour (as `displayed_owners` colours a board nobody has moved on) and the map's starting
 * units. Countries the match leaves out start with no units and neutral home land.
 */
export function startingBoard(
  nodes: NodeLayer,
  inactive: readonly Power[] = [],
  /** A Setup game (#293) starts with no units: the players build their own. */
  noUnits = false,
): BoardPreview {
  const out = new Set(inactive);
  const ownership: Record<string, Power> = {};
  for (const province of Object.values(nodes.provinces)) {
    if (!province.homePower || out.has(province.homePower)) continue;
    if (province.type === 'SEA' || province.type === 'IMPASSABLE') continue;
    ownership[province.id] = province.homePower;
  }
  return {
    ownership,
    units: nodes.startingUnits
      .filter((unit) => !noUnits && !out.has(unit.power))
      .map((unit) => ({
        power: unit.power,
        unit_type: unit.unitType,
        province: unit.province,
        coast: unit.coast,
      })),
  };
}
