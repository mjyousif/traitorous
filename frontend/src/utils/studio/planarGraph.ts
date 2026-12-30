import type { ProvinceType } from '../../types/diplomacy';
import type { NodeLayer, Point, ProvinceNodeDef } from '../../types/mapPack';
import type { StudioEdge, StudioEdgeMode } from './studioTypes';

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

/**
 * Returns the first unused `(fromCoast, toCoast)` fleet link pair for an existing
 * split-coast province pair (`provA.id < provB.id`), or `null` if none remain.
 */
export function findNextUnusedCoastPair(
  provA: ProvinceNodeDef | undefined,
  provB: ProvinceNodeDef | undefined,
  edges: StudioEdge[],
): { fromCoast?: string; toCoast?: string } | null {
  if (!provA || !provB) return null;
  if (
    provA.type === 'LAND' ||
    provA.type === 'IMPASSABLE' ||
    provB.type === 'LAND' ||
    provB.type === 'IMPASSABLE'
  ) {
    return null;
  }
  if (provA.coasts.length === 0 && provB.coasts.length === 0) return null;

  const coastsA: (string | undefined)[] =
    provA.coasts.length > 0 ? provA.coasts : [undefined];
  const coastsB: (string | undefined)[] =
    provB.coasts.length > 0 ? provB.coasts : [undefined];

  const used = new Set<string>();
  for (const edge of edges) {
    if (!edgeMatchesPair(edge, provA.id, provB.id)) continue;
    if (edge.mode !== 'fleet' && edge.mode !== 'both') continue;
    const isForward = edge.from === provA.id;
    const rawA = isForward ? edge.fromCoast : edge.toCoast;
    const rawB = isForward ? edge.toCoast : edge.fromCoast;
    const cA =
      provA.coasts.length > 0
        ? rawA && provA.coasts.includes(rawA)
          ? rawA
          : provA.coasts[0]
        : undefined;
    const cB =
      provB.coasts.length > 0
        ? rawB && provB.coasts.includes(rawB)
          ? rawB
          : provB.coasts[0]
        : undefined;
    used.add(`${cA ?? ''}|${cB ?? ''}`);
  }

  for (const cA of coastsA) {
    for (const cB of coastsB) {
      if (!used.has(`${cA ?? ''}|${cB ?? ''}`)) {
        return {
          ...(cA ? { fromCoast: cA } : {}),
          ...(cB ? { toCoast: cB } : {}),
        };
      }
    }
  }
  return null;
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
function autoDeriveProvinceTypes(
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

/** Reconstruct deduplicated `StudioEdge[]` from a loaded `NodeLayer`, preserving distinct split-coast links. */
export function edgesFromNodeLayer(nodes: NodeLayer): StudioEdge[] {
  const byKey = new Map<string, StudioEdge>();
  const basePairKey = (a: string, b: string) =>
    a < b ? `${a}|${b}` : `${b}|${a}`;

  for (const [pid, prov] of Object.entries(nodes.provinces)) {
    for (const nbr of prov.armyAdj) {
      const target = nbr.split('/')[0];
      if (!nodes.provinces[target] || pid === target) continue;
      const key = basePairKey(pid, target);
      if (!byKey.has(key)) {
        const [from, to] = pid < target ? [pid, target] : [target, pid];
        byKey.set(key, { id: `e_${from}_${to}`, from, to, mode: 'army' });
      }
    }

    for (const [coast, targets] of Object.entries(prov.fleetAdj)) {
      for (const raw of targets) {
        const [target, targetCoast] = raw.split('/');
        if (!nodes.provinces[target] || pid === target) continue;
        const [from, to] = pid < target ? [pid, target] : [target, pid];
        const fromCoast =
          pid < target ? coast || undefined : targetCoast || undefined;
        const toCoast =
          pid < target ? targetCoast || undefined : coast || undefined;
        const baseKey = basePairKey(pid, target);
        const existingBase = byKey.get(baseKey);
        const hasCoasts = Boolean(fromCoast || toCoast);
        const coastKey = hasCoasts
          ? `${baseKey}|${fromCoast ?? ''}|${toCoast ?? ''}`
          : baseKey;

        if (!existingBase) {
          byKey.set(baseKey, {
            id: `e_${from}_${to}`,
            from,
            to,
            mode: 'fleet',
            ...(fromCoast && { fromCoast }),
            ...(toCoast && { toCoast }),
          });
        } else if (existingBase.mode === 'army') {
          existingBase.mode = 'both';
          if (fromCoast) existingBase.fromCoast = fromCoast;
          if (toCoast) existingBase.toCoast = toCoast;
        } else if (
          hasCoasts &&
          (existingBase.fromCoast !== fromCoast ||
            existingBase.toCoast !== toCoast) &&
          !byKey.has(coastKey)
        ) {
          const suffix = [fromCoast, toCoast].filter(Boolean).join('_');
          byKey.set(coastKey, {
            id: `e_${from}_${to}_${suffix}`,
            from,
            to,
            mode: 'fleet',
            ...(fromCoast && { fromCoast }),
            ...(toCoast && { toCoast }),
          });
        }
      }
    }
  }

  return Array.from(byKey.values()).sort((a, b) => a.id.localeCompare(b.id));
}
