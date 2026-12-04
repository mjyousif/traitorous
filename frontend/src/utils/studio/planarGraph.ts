import type { ProvinceType } from '../../types/diplomacy';
import type { NodeLayer, Point, ProvinceNodeDef } from '../../types/mapPack';
import { collectDatcNamingIssues } from './datcKeywords';
import type {
  MapValidationIssue,
  MapValidationReport,
  StudioDraft,
  StudioEdge,
  StudioEdgeMode,
} from './studioTypes';

const EPS = 1e-6;

function orientation(a: Point, b: Point, c: Point): number {
  const val = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (Math.abs(val) <= EPS) return 0;
  return val > 0 ? 1 : -1;
}

function onSegment(a: Point, b: Point, p: Point): boolean {
  return (
    p.x <= Math.max(a.x, b.x) + EPS &&
    p.x >= Math.min(a.x, b.x) - EPS &&
    p.y <= Math.max(a.y, b.y) + EPS &&
    p.y >= Math.min(a.y, b.y) - EPS
  );
}

function samePoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) <= EPS;
}

/**
 * Strict planar intersection check between segments AB and CD.
 * Shared endpoints are allowed (non-crossing); collinear interior overlaps count as crossing.
 */
export function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  if (
    samePoint(a, c) ||
    samePoint(a, d) ||
    samePoint(b, c) ||
    samePoint(b, d)
  ) {
    return false;
  }
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(a, b, c)) return true;
  if (o2 === 0 && onSegment(a, b, d)) return true;
  if (o3 === 0 && onSegment(c, d, a)) return true;
  if (o4 === 0 && onSegment(c, d, b)) return true;
  return false;
}

export function edgeMatchesPair(
  edge: StudioEdge,
  u: string,
  v: string,
): boolean {
  return (
    (edge.from === u && edge.to === v) || (edge.from === v && edge.to === u)
  );
}

/** Return IDs of all existing edges that would cross segment (u, v). */
export function findEdgeCrossings(
  positions: Record<string, Point>,
  edges: StudioEdge[],
  u: string,
  v: string,
): string[] {
  const pu = positions[u];
  const pv = positions[v];
  if (!pu || !pv || u === v) return [];

  const crossings: string[] = [];
  for (const edge of edges) {
    if (edge.from === u || edge.to === u || edge.from === v || edge.to === v) {
      continue;
    }
    const p1 = positions[edge.from];
    const p2 = positions[edge.to];
    if (!p1 || !p2) continue;
    if (segmentsCross(pu, pv, p1, p2)) {
      crossings.push(edge.id);
    }
  }
  return crossings;
}

/** Return IDs of crossing edge pairs if `nodeId` were moved to `candidatePos`. */
export function findCrossingsOnNodeMove(
  positions: Record<string, Point>,
  edges: StudioEdge[],
  nodeId: string,
  candidatePos: Point,
): string[] {
  const nextPositions = { ...positions, [nodeId]: candidatePos };
  const attached = edges.filter((e) => e.from === nodeId || e.to === nodeId);
  const bad = new Set<string>();

  for (const edge of attached) {
    const p1 = nextPositions[edge.from];
    const p2 = nextPositions[edge.to];
    if (!p1 || !p2) continue;
    for (const other of edges) {
      if (other.id === edge.id) continue;
      if (
        other.from === edge.from ||
        other.from === edge.to ||
        other.to === edge.from ||
        other.to === edge.to
      ) {
        continue;
      }
      const q1 = nextPositions[other.from];
      const q2 = nextPositions[other.to];
      if (!q1 || !q2) continue;
      if (segmentsCross(p1, p2, q1, q2)) {
        bad.add(edge.id);
        bad.add(other.id);
      }
    }
  }
  return Array.from(bad);
}

/** Choose default edge traversal mode based on endpoint terrain types. */
export function defaultEdgeModeFor(
  a: ProvinceNodeDef | undefined,
  b: ProvinceNodeDef | undefined,
): StudioEdgeMode | null {
  if (!a || !b) return null;
  if (a.type === 'IMPASSABLE' || b.type === 'IMPASSABLE') return 'border';
  if (a.type === 'SEA' && b.type === 'SEA') return 'fleet';
  if (
    (a.type === 'SEA' && b.type !== 'SEA') ||
    (b.type === 'SEA' && a.type !== 'SEA')
  ) {
    return 'fleet';
  }
  if (a.type === 'COAST' && b.type === 'COAST') return 'both';
  return 'army';
}

/** Auto-promote `LAND` provinces connected to `SEA` (or with split coasts) to `COAST`. */
export function autoDeriveProvinceTypes(
  provinces: Record<string, ProvinceNodeDef>,
  edges: StudioEdge[],
): Record<string, ProvinceNodeDef> {
  const seaConnected = new Set<string>();
  for (const edge of edges) {
    if (edge.mode === 'army' || edge.mode === 'border') continue;
    const pa = provinces[edge.from];
    const pb = provinces[edge.to];
    if (
      pa?.type === 'SEA' &&
      pb &&
      pb.type !== 'SEA' &&
      pb.type !== 'IMPASSABLE'
    ) {
      seaConnected.add(pb.id);
    }
    if (
      pb?.type === 'SEA' &&
      pa &&
      pa.type !== 'SEA' &&
      pa.type !== 'IMPASSABLE'
    ) {
      seaConnected.add(pa.id);
    }
  }

  const next: Record<string, ProvinceNodeDef> = {};
  for (const [pid, prov] of Object.entries(provinces)) {
    let type: ProvinceType = prov.type;
    if (type === 'LAND' && (seaConnected.has(pid) || prov.coasts.length > 0)) {
      type = 'COAST';
    } else if (
      type === 'COAST' &&
      !seaConnected.has(pid) &&
      prov.coasts.length === 0 &&
      !edges.some(
        (e) =>
          (e.from === pid || e.to === pid) &&
          (e.mode === 'fleet' || e.mode === 'both'),
      )
    ) {
      type = 'LAND';
    }
    next[pid] = type === prov.type ? prov : { ...prov, type };
  }
  return next;
}

/** Rebuild symmetric `armyAdj` and `fleetAdj` on every province from `edges`. */
export function syncNodeLayerFromEdges(
  rawProvinces: Record<string, ProvinceNodeDef>,
  edges: StudioEdge[],
): Record<string, ProvinceNodeDef> {
  const provinces = autoDeriveProvinceTypes(rawProvinces, edges);
  const armyMap: Record<string, Set<string>> = {};
  const fleetMap: Record<string, Record<string, Set<string>>> = {};

  for (const [pid, prov] of Object.entries(provinces)) {
    armyMap[pid] = new Set();
    fleetMap[pid] = {};
    if (prov.coasts.length > 0) {
      for (const c of prov.coasts) fleetMap[pid][c] = new Set();
    } else if (prov.type === 'COAST' || prov.type === 'SEA') {
      fleetMap[pid][''] = new Set();
    }
  }

  for (const edge of edges) {
    if (edge.mode === 'border') continue;
    const a = provinces[edge.from];
    const b = provinces[edge.to];
    if (!a || !b || a.id === b.id) continue;
    if (a.type === 'IMPASSABLE' || b.type === 'IMPASSABLE') continue;

    if (
      (edge.mode === 'army' || edge.mode === 'both') &&
      a.type !== 'SEA' &&
      b.type !== 'SEA'
    ) {
      armyMap[a.id].add(b.id);
      armyMap[b.id].add(a.id);
    }

    if (
      (edge.mode === 'fleet' || edge.mode === 'both') &&
      a.type !== 'LAND' &&
      b.type !== 'LAND'
    ) {
      const aCoast =
        a.coasts.length > 0
          ? edge.fromCoast && a.coasts.includes(edge.fromCoast)
            ? edge.fromCoast
            : a.coasts[0]
          : '';
      const bCoast =
        b.coasts.length > 0
          ? edge.toCoast && b.coasts.includes(edge.toCoast)
            ? edge.toCoast
            : b.coasts[0]
          : '';
      const targetForA = bCoast ? `${b.id}/${bCoast}` : b.id;
      const targetForB = aCoast ? `${a.id}/${aCoast}` : a.id;
      if (!fleetMap[a.id][aCoast]) fleetMap[a.id][aCoast] = new Set();
      if (!fleetMap[b.id][bCoast]) fleetMap[b.id][bCoast] = new Set();
      fleetMap[a.id][aCoast].add(targetForA);
      fleetMap[b.id][bCoast].add(targetForB);
    }
  }

  const out: Record<string, ProvinceNodeDef> = {};
  for (const [pid, prov] of Object.entries(provinces)) {
    const fleetAdj: Record<string, string[]> = {};
    for (const [k, set] of Object.entries(fleetMap[pid])) {
      fleetAdj[k] = Array.from(set).sort();
    }
    out[pid] = {
      ...prov,
      armyAdj: Array.from(armyMap[pid]).sort(),
      fleetAdj:
        prov.type === 'LAND' || prov.type === 'IMPASSABLE' ? {} : fleetAdj,
    };
  }
  return out;
}

/** Reconstruct deduplicated `StudioEdge[]` from a loaded `NodeLayer`. */
export function edgesFromNodeLayer(nodes: NodeLayer): StudioEdge[] {
  const byPair = new Map<string, StudioEdge>();
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  for (const [pid, prov] of Object.entries(nodes.provinces)) {
    for (const nbr of prov.armyAdj) {
      const target = nbr.split('/')[0];
      if (!nodes.provinces[target] || pid === target) continue;
      const key = pairKey(pid, target);
      if (!byPair.has(key)) {
        const [from, to] = pid < target ? [pid, target] : [target, pid];
        byPair.set(key, { id: `e_${from}_${to}`, from, to, mode: 'army' });
      }
    }

    for (const [coast, targets] of Object.entries(prov.fleetAdj)) {
      for (const raw of targets) {
        const [target, targetCoast] = raw.split('/');
        if (!nodes.provinces[target] || pid === target) continue;
        const key = pairKey(pid, target);
        const existing = byPair.get(key);
        const fromCoast =
          pid < target ? coast || undefined : targetCoast || undefined;
        const toCoast =
          pid < target ? targetCoast || undefined : coast || undefined;
        if (!existing) {
          const [from, to] = pid < target ? [pid, target] : [target, pid];
          byPair.set(key, {
            id: `e_${from}_${to}`,
            from,
            to,
            mode: 'fleet',
            ...(fromCoast && { fromCoast }),
            ...(toCoast && { toCoast }),
          });
        } else if (existing.mode === 'army') {
          existing.mode = 'both';
          if (fromCoast) existing.fromCoast = fromCoast;
          if (toCoast) existing.toCoast = toCoast;
        }
      }
    }
  }

  return Array.from(byPair.values()).sort((a, b) => a.id.localeCompare(b.id));
}

/** Real-time client validation report (crossings, topology, geometry, powers, SCs). */
export function analyzeDraftClient(draft: StudioDraft): MapValidationReport {
  const errors: MapValidationIssue[] = [];
  const warnings: MapValidationIssue[] = [];
  const provs = draft.nodes.provinces;
  const provIds = Object.keys(provs);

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

  // Planar crossing check
  for (let i = 0; i < draft.edges.length; i++) {
    const e1 = draft.edges[i];
    const p1 = draft.nodePositions[e1.from];
    const p2 = draft.nodePositions[e1.to];
    if (!p1 || !p2) continue;
    for (let j = i + 1; j < draft.edges.length; j++) {
      const e2 = draft.edges[j];
      if (
        e1.from === e2.from ||
        e1.from === e2.to ||
        e1.to === e2.from ||
        e1.to === e2.to
      ) {
        continue;
      }
      const q1 = draft.nodePositions[e2.from];
      const q2 = draft.nodePositions[e2.to];
      if (q1 && q2 && segmentsCross(p1, p2, q1, q2)) {
        errors.push({
          code: 'PLANAR_CROSSING',
          severity: 'error',
          message: `Edges ${e1.from}-${e1.to} and ${e2.from}-${e2.to} cross each other.`,
          provinceId: e1.from,
        });
      }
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

  // Disconnected navigable provinces
  const navigable = provIds.filter((id) => provs[id].type !== 'IMPASSABLE');
  if (navigable.length > 1) {
    const adj = new Map<string, string[]>();
    for (const id of navigable) adj.set(id, []);
    for (const e of draft.edges) {
      if (e.mode === 'border') continue;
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
