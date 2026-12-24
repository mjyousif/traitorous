import { collectDatcNamingIssues } from './datcKeywords';
import type {
  MapValidationIssue,
  MapValidationReport,
  StudioDraft,
} from './studioTypes';

/** Real-time client validation report (powers, SCs, starting units, crossings, topology, geometry). */
export function analyzeDraftClient(draft: StudioDraft): MapValidationReport {
  const errors: MapValidationIssue[] = [];
  const warnings: MapValidationIssue[] = [];
  const provs = draft.nodes.provinces;
  const provIds = Object.keys(provs);
  const powerIds = new Set(draft.nodes.powers.map((p) => p.id));

  if (!/^[a-z0-9_-]{1,64}$/.test(draft.manifest.id)) {
    errors.push({
      code: 'INVALID_MAP_ID',
      severity: 'error',
      message: 'Map ID must be lowercase alphanumeric, _ or - (1-64 chars).',
    });
  }
  if (!draft.manifest.name.trim()) {
    errors.push({
      code: 'EMPTY_MAP_NAME',
      severity: 'error',
      message: 'Map name cannot be empty.',
    });
  }
  if (draft.nodes.powers.length < 2) {
    errors.push({
      code: 'TOO_FEW_POWERS',
      severity: 'error',
      message: 'At least 2 powers are required.',
    });
  }

  errors.push(...collectDatcNamingIssues(draft));

  const scCount = provIds.filter((id) => provs[id].isSupplyCenter).length;
  if (scCount < 2) {
    errors.push({
      code: 'TOO_FEW_SCS',
      severity: 'error',
      message: 'At least 2 supply centers are required.',
    });
  } else if (draft.manifest.victoryCenters > scCount) {
    errors.push({
      code: 'VICTORY_EXCEEDS_SCS',
      severity: 'error',
      message: `Victory threshold (${draft.manifest.victoryCenters}) exceeds total SCs (${scCount}).`,
    });
  }

  // Starting unit legality parity with backend map_validator.py
  if (draft.nodes.startingUnits.length === 0) {
    errors.push({
      code: 'NO_STARTING_UNITS',
      severity: 'error',
      message:
        'Map must place at least 1 starting unit before playtesting or publishing.',
    });
  }
  const occupied = new Set<string>();
  const unitsByPower = new Map<string, number>();
  for (const unit of draft.nodes.startingUnits) {
    if (!powerIds.has(unit.power)) {
      errors.push({
        code: 'UNKNOWN_UNIT_POWER',
        severity: 'error',
        message: `Starting unit '${unit.id}' references unknown power '${unit.power}'.`,
        provinceId: unit.province,
        powerId: unit.power,
      });
    } else {
      unitsByPower.set(unit.power, (unitsByPower.get(unit.power) ?? 0) + 1);
    }
    const prov = provs[unit.province];
    if (!prov) {
      errors.push({
        code: 'UNKNOWN_UNIT_PROVINCE',
        severity: 'error',
        message: `Starting unit '${unit.id}' references unknown province '${unit.province}'.`,
        provinceId: unit.province,
        powerId: unit.power,
      });
      continue;
    }
    if (prov.type === 'IMPASSABLE') {
      errors.push({
        code: 'UNIT_ON_IMPASSABLE',
        severity: 'error',
        message: `Starting unit '${unit.id}' cannot stand on impassable province '${prov.id}'.`,
        provinceId: prov.id,
        powerId: unit.power,
      });
    } else if (unit.unitType === 'A' && prov.type === 'SEA') {
      errors.push({
        code: 'ARMY_ON_SEA',
        severity: 'error',
        message: `Army '${unit.id}' cannot start in sea province '${prov.id}'.`,
        provinceId: prov.id,
        powerId: unit.power,
      });
    } else if (unit.unitType === 'F' && prov.type === 'LAND') {
      errors.push({
        code: 'FLEET_ON_LAND',
        severity: 'error',
        message: `Fleet '${unit.id}' cannot start in inland province '${prov.id}'.`,
        provinceId: prov.id,
        powerId: unit.power,
      });
    }
    if (unit.coast) {
      if (unit.unitType !== 'F' || !prov.coasts.includes(unit.coast)) {
        errors.push({
          code: 'INVALID_UNIT_COAST',
          severity: 'error',
          message: `Starting unit '${unit.id}' coast '${unit.coast}' is invalid for '${prov.id}'.`,
          provinceId: prov.id,
          powerId: unit.power,
        });
      }
    } else if (prov.coasts.length > 0 && unit.unitType === 'F') {
      errors.push({
        code: 'MISSING_SPLIT_COAST',
        severity: 'error',
        message: `Fleet '${unit.id}' on split-coast province '${prov.id}' must specify a coast.`,
        provinceId: prov.id,
        powerId: unit.power,
      });
    }
    if (occupied.has(unit.province)) {
      errors.push({
        code: 'DUPLICATE_STARTING_PROVINCE',
        severity: 'error',
        message: `Province '${unit.province}' has multiple starting units.`,
        provinceId: unit.province,
        powerId: unit.power,
      });
    }
    occupied.add(unit.province);
  }

  for (const pwr of draft.nodes.powers) {
    if ((unitsByPower.get(pwr.id) ?? 0) === 0) {
      warnings.push({
        code: 'POWER_WITHOUT_UNITS',
        severity: 'warning',
        message: `Power '${pwr.name}' (${pwr.id}) has no starting units.`,
        powerId: pwr.id,
      });
    }
    const hasHomeSc = provIds.some(
      (id) => provs[id].isSupplyCenter && provs[id].homePower === pwr.id,
    );
    if (!hasHomeSc) {
      warnings.push({
        code: 'POWER_WITHOUT_HOME_SC',
        severity: 'warning',
        message: `Power '${pwr.name}' (${pwr.id}) has no home supply center.`,
        powerId: pwr.id,
      });
    }
  }

  for (const pid of provIds) {
    if (!draft.geometry.provinces[pid]?.path?.trim()) {
      errors.push({
        code: 'MISSING_GEOMETRY',
        severity: 'error',
        message: `Province '${pid}' needs a border polygon (Generate Borders).`,
        provinceId: pid,
      });
    }
    if (!draft.style.provinces[pid]) {
      errors.push({
        code: 'MISSING_PROVINCE_STYLE',
        severity: 'error',
        message: `Province '${pid}' is missing unit/marker coordinates.`,
        provinceId: pid,
      });
    }
  }

  // Movement connectivity checks
  const navigable = provIds.filter((id) => provs[id].type !== 'IMPASSABLE');
  const movementEdges = draft.edges.filter((e) => e.mode !== 'border');
  if (navigable.length >= 2 && movementEdges.length === 0) {
    errors.push({
      code: 'NO_MOVEMENT_EDGES',
      severity: 'error',
      message: 'Map has no movement edges connecting any provinces.',
    });
  } else if (navigable.length > 1) {
    const adj = new Map<string, string[]>();
    for (const id of navigable) adj.set(id, []);
    for (const e of movementEdges) {
      if (adj.has(e.from) && adj.has(e.to)) {
        adj.get(e.from)?.push(e.to);
        adj.get(e.to)?.push(e.from);
      }
    }
    const seen = new Set<string>([navigable[0]]);
    const queue = [navigable[0]];
    while (queue.length > 0) {
      const cur = queue.shift() as string;
      for (const nxt of adj.get(cur) ?? []) {
        if (!seen.has(nxt)) {
          seen.add(nxt);
          queue.push(nxt);
        }
      }
    }
    for (const id of navigable) {
      if (!seen.has(id)) {
        warnings.push({
          code: 'DISCONNECTED_PROVINCE',
          severity: 'warning',
          message: `Province '${id}' is disconnected from the graph.`,
          provinceId: id,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stats: {
      provinceCount: provIds.length,
      landCount: provIds.filter((id) => provs[id].type === 'LAND').length,
      coastCount: provIds.filter((id) => provs[id].type === 'COAST').length,
      seaCount: provIds.filter((id) => provs[id].type === 'SEA').length,
      impassableCount: provIds.filter((id) => provs[id].type === 'IMPASSABLE')
        .length,
      scCount,
      powerCount: draft.nodes.powers.length,
      unitCount: draft.nodes.startingUnits.length,
      victoryCenters: draft.manifest.victoryCenters,
    },
  };
}
