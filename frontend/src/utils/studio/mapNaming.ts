import type { MapValidationIssue, StudioDraft } from './studioTypes';

/** Every province ID is three capital letters or digits. */
export function isProvinceId(id: string): boolean {
  return /^[A-Z0-9]{3}$/.test(id);
}

/** A nation ID made from the name the player typed, different from every ID in `taken`. */
export function makePowerId(name: string, taken: ReadonlySet<string>): string {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  // It starts with a letter and has at least two characters.
  const base = /^[A-Z][A-Z0-9_]/.test(words) ? words : `N_${words || 'POWER'}`;
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
  return id;
}

function normalizeName(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toUpperCase();
}

/**
 * Names that players would mistake for one another: two provinces with one name, and a nation
 * called like a province. Mirrors `backend/engine/map_naming.py`.
 */
export function collectNamingIssues(draft: StudioDraft): MapValidationIssue[] {
  const issues: MapValidationIssue[] = [];
  const provinceIds = new Set(Object.keys(draft.nodes.provinces));
  const provinceNames = new Map<string, string>();

  for (const [pid, prov] of Object.entries(draft.nodes.provinces)) {
    const name = normalizeName(prov.name);
    if (!name) continue;
    const other = provinceNames.get(name);
    if (other === undefined) {
      provinceNames.set(name, pid);
    } else {
      issues.push({
        code: 'DUPLICATE_DATC_ALIAS',
        severity: 'error',
        provinceId: pid,
        message: `Province '${pid}' shares display name '${prov.name}' with '${other}'.`,
      });
    }
  }

  const isProvince = (name: string) =>
    provinceIds.has(name) || provinceNames.has(name);
  for (const power of draft.nodes.powers) {
    if (isProvince(power.id)) {
      issues.push({
        code: 'DUPLICATE_DATC_ALIAS',
        severity: 'error',
        powerId: power.id,
        message: `Nation ID '${power.id}' collides with a province ID or name.`,
      });
    }
    const adjective = normalizeName(power.adjective).replaceAll(' ', '_'); // As an ID would spell it.
    if (adjective !== power.id && isProvince(adjective)) {
      issues.push({
        code: 'DUPLICATE_DATC_ALIAS',
        severity: 'error',
        powerId: power.id,
        message: `Nation adjective '${power.adjective}' collides with a province ID or name.`,
      });
    }
  }
  return issues;
}
