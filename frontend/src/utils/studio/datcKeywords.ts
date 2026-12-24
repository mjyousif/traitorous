import type { MapValidationIssue, StudioDraft } from './studioTypes';

/** All reserved tokens from `diplomacy.engine.map.KEYWORDS`. */
export const RESERVED_DATC_KEYWORDS: ReadonlySet<string> = new Set([
  '-',
  '>',
  'ARMY',
  'AT',
  'ATTACK',
  'ATTACKING',
  'ATTACKS',
  'BOUNCE',
  'BUILD',
  'BUILDING',
  'BUILDS',
  'BY',
  'CONVOY',
  'CONVOYING',
  'CONVOYS',
  'CUT',
  'DESTROY',
  'DESTROYED',
  'DESTROYING',
  'DESTROYS',
  'DISBAND',
  'DISBANDING',
  'DISBANDS',
  'DISLODGED',
  'EC',
  'FLEET',
  'FROM',
  'HOLD',
  'HOLDING',
  'HOLDS',
  'IN',
  'IS',
  'KEEP',
  'KEEPING',
  'KEEPS',
  'MOVE',
  'MOVES',
  'MOVING',
  'NC',
  'OF',
  'ON',
  'OR',
  'OVER',
  'PROXIES',
  'PROXY',
  'PROXYING',
  'REMOVE',
  'REMOVES',
  'REMOVING',
  'RETREAT',
  'RETREATING',
  'RETREATS',
  'SC',
  'SUPPORT',
  'SUPPORTING',
  'SUPPORTS',
  'THE',
  'THROUGH',
  'TO',
  'TSR',
  'VIA',
  'VOID',
  'WAIVE',
  'WAIVED',
  'WAIVES',
  'WAIVING',
  'WC',
  'WILL',
  'WING',
  'WITH',
]);

/** 3-letter keywords that break or collide in `diplomacy` province IDs. */
export const RESERVED_PROVINCE_IDS: ReadonlySet<string> = new Set([
  'CUT',
  'THE',
  'TSR',
  'VIA',
]);

/** Top-level `.map` directives that cannot be used as Power IDs. */
export const RESERVED_POWER_DIRECTIVES: ReadonlySet<string> = new Set([
  'VICTORY',
  'USE',
  'USES',
  'MAP',
  'BEGIN',
  'RULE',
  'RULES',
  'OWNS',
  'CENTERS',
  'INHABITS',
  'HOME',
  'HOMES',
  'UNITS',
  'A',
  'F',
  'DUMMY',
  'DUMMIES',
  'DROP',
  'AMEND',
  'WATER',
  'LAND',
  'COAST',
  'PORT',
  'SHUT',
  'UNPLAYED',
  'NEUTRAL',
  'UNOWNED',
]);

function normalizeWord(text: string): string {
  return text.trim().toUpperCase();
}

/** True when a 3-char province code collides with a `python-diplomacy` keyword. */
export function isReservedProvinceId(id: string): boolean {
  const up = normalizeWord(id);
  return RESERVED_PROVINCE_IDS.has(up) || RESERVED_DATC_KEYWORDS.has(up);
}

/**
 * True when a 3-char province ID is safe from Python's `str.istitle()` trap
 * in `python-diplomacy` `.map` files (e.g. `'N01'.istitle() === True` causes
 * the parser to treat the province as a fleet-only Titlecase token and raise
 * `ONE-WAY ADJACENCY`).
 */
export function isDatcCaseSafeProvinceId(code: string): boolean {
  const up = normalizeWord(code);
  return /^[A-Z0-9]{3}$/.test(up) && /[A-Z]{2}/.test(up);
}

/** Generate a DATC-valid power ID that avoids 1/3-char lengths and reserved directives. */
export function makeSafePowerId(
  rawName: string,
  existingIds: ReadonlySet<string>,
): string {
  const raw = rawName
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  let base = /^[A-Z]/.test(raw) ? raw : `N_${raw || 'POWER'}`;
  if (
    base.length === 1 ||
    base.length === 3 ||
    RESERVED_POWER_DIRECTIVES.has(base) ||
    RESERVED_DATC_KEYWORDS.has(base)
  ) {
    base = `${base.slice(0, 18)}_POWER`;
  }
  let candidate = base;
  let suffix = 2;
  while (
    existingIds.has(candidate) ||
    candidate.length === 1 ||
    candidate.length === 3 ||
    RESERVED_POWER_DIRECTIVES.has(candidate) ||
    RESERVED_DATC_KEYWORDS.has(candidate)
  ) {
    candidate = `${base.slice(0, 20)}_${suffix++}`;
  }
  return candidate;
}

/** Check province IDs/names and power IDs/adjectives against `python-diplomacy` `.map` parser rules. */
export function collectDatcNamingIssues(
  draft: StudioDraft,
): MapValidationIssue[] {
  const issues: MapValidationIssue[] = [];
  const provinceNames = new Map<string, string>();
  const provinceIds = new Set(Object.keys(draft.nodes.provinces));

  for (const [pid, prov] of Object.entries(draft.nodes.provinces)) {
    const upId = normalizeWord(pid);
    if (RESERVED_PROVINCE_IDS.has(upId) || RESERVED_DATC_KEYWORDS.has(upId)) {
      issues.push({
        code: 'RESERVED_PROVINCE_ID',
        severity: 'error',
        provinceId: pid,
        message: `Province ID '${pid}' is a reserved order keyword (e.g. THE, CUT, TSR, VIA). Choose another 3-char code.`,
      });
    } else if (/^[A-Z0-9]{3}$/.test(upId) && !isDatcCaseSafeProvinceId(upId)) {
      issues.push({
        code: 'INVALID_PROVINCE_ID',
        severity: 'error',
        provinceId: pid,
        message: `Province ID '${pid}' must contain at least two consecutive letters (e.g. 'NAA', 'PAR') for DATC compatibility.`,
      });
    }

    const upName = normalizeWord(prov.name).replace(/=/g, '-');
    if (upName.includes('->')) {
      issues.push({
        code: 'RESERVED_PROVINCE_NAME',
        severity: 'error',
        provinceId: pid,
        message: `Province '${pid}' name cannot contain '->'.`,
      });
    } else if (RESERVED_DATC_KEYWORDS.has(upName)) {
      issues.push({
        code: 'RESERVED_PROVINCE_NAME',
        severity: 'error',
        provinceId: pid,
        message: `Province name '${prov.name}' is a reserved order keyword and cannot be used cleanly in order parsing.`,
      });
    } else if (upName) {
      const existingPid = provinceNames.get(upName);
      if (existingPid && existingPid !== pid) {
        issues.push({
          code: 'DUPLICATE_DATC_ALIAS',
          severity: 'error',
          provinceId: pid,
          message: `Province '${pid}' shares display name '${prov.name}' with '${existingPid}'.`,
        });
      } else {
        provinceNames.set(upName, pid);
      }
    }
  }

  for (const pwr of draft.nodes.powers) {
    const upPower = normalizeWord(pwr.id);
    if (
      RESERVED_POWER_DIRECTIVES.has(upPower) ||
      RESERVED_DATC_KEYWORDS.has(upPower)
    ) {
      issues.push({
        code: 'RESERVED_POWER_ID',
        severity: 'error',
        powerId: pwr.id,
        message: `Nation ID '${pwr.id}' collides with a reserved .map directive or keyword.`,
      });
    }
    if (upPower.length === 1 || upPower.length === 3) {
      issues.push({
        code: 'INVALID_POWER_ID_LENGTH',
        severity: 'error',
        powerId: pwr.id,
        message: `Nation ID '${pwr.id}' cannot be ${upPower.length} character(s) long in python-diplomacy (e.g. rename 'USA' -> 'UNITED_STATES' or 'HAN' -> 'HAN_STATE').`,
      });
    }
    if (provinceIds.has(upPower) || provinceNames.has(upPower)) {
      issues.push({
        code: 'DUPLICATE_DATC_ALIAS',
        severity: 'error',
        powerId: pwr.id,
        message: `Nation ID '${pwr.id}' collides with a province ID or name.`,
      });
    }
    const adj = normalizeWord(pwr.adjective).replace(/=/g, '-');
    if (
      adj &&
      adj !== upPower &&
      (provinceIds.has(adj) || provinceNames.has(adj))
    ) {
      issues.push({
        code: 'DUPLICATE_DATC_ALIAS',
        severity: 'error',
        powerId: pwr.id,
        message: `Nation adjective '${pwr.adjective}' collides with a province ID or name.`,
      });
    }
  }

  return issues;
}
