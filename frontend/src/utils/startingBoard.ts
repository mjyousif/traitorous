import type { BoardPreview, Power } from '../types/diplomacy';
import type { NodeLayer } from '../types/mapPack';

/**
 * The board a new game on a map starts with, as a mini map draws it: every power's home land in
 * its colour (as `displayed_owners` colours a board nobody has moved on) and the map's starting
 * units.
 */
export function startingBoard(nodes: NodeLayer): BoardPreview {
  const ownership: Record<string, Power> = {};
  for (const province of Object.values(nodes.provinces)) {
    if (!province.homePower) continue;
    if (province.type === 'SEA' || province.type === 'IMPASSABLE') continue;
    ownership[province.id] = province.homePower;
  }
  return {
    ownership,
    units: nodes.startingUnits.map((unit) => ({
      power: unit.power,
      unit_type: unit.unitType,
      province: unit.province,
      coast: unit.coast,
    })),
  };
}
