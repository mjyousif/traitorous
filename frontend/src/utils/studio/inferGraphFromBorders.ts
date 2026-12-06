import type {
  GeometryLayer,
  NodeLayer,
  Point,
  ProvinceNodeDef,
} from '../../types/mapPack';
import { parseMultiPolygonPath } from './polygonGenerator';
import type { StudioEdge } from './studioTypes';

function ptToSegDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq),
  );
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function sharedSegmentOverlap(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
): number {
  const da = Math.hypot(a2.x - a1.x, a2.y - a1.y);
  const db = Math.hypot(b2.x - b1.x, b2.y - b1.y);
  if (da < 1 || db < 1) return 0;
  const ux = (a2.x - a1.x) / da;
  const uy = (a2.y - a1.y) / da;
  const cross = Math.abs(ux * ((b2.y - b1.y) / db) - uy * ((b2.x - b1.x) / db));
  if (cross > 0.25) return 0;
  const t1 = (b1.x - a1.x) * ux + (b1.y - a1.y) * uy;
  const t2 = (b2.x - a1.x) * ux + (b2.y - a1.y) * uy;
  const lo = Math.max(0, Math.min(t1, t2));
  const hi = Math.min(da, Math.max(t1, t2));
  if (hi - lo <= 1) return 0;
  const midT = (lo + hi) / 2;
  const midPt = { x: a1.x + midT * ux, y: a1.y + midT * uy };
  return ptToSegDist(midPt, b1, b2) <= 4.5 ? hi - lo : 0;
}

function sharedRingsOverlap(ringsA: Point[][], ringsB: Point[][]): number {
  let total = 0;
  for (const polyA of ringsA) {
    for (const polyB of ringsB) {
      for (let i = 0; i < polyA.length; i++) {
        const a1 = polyA[i];
        const a2 = polyA[(i + 1) % polyA.length];
        for (let j = 0; j < polyB.length; j++) {
          total += sharedSegmentOverlap(
            a1,
            a2,
            polyB[j],
            polyB[(j + 1) % polyB.length],
          );
          if (total >= 6) return total;
        }
      }
    }
  }
  return total;
}

function bboxOf(rings: Point[][]) {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const r of rings) {
    for (const p of r) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  return { minX: minX - 6, minY: minY - 6, maxX: maxX + 6, maxY: maxY + 6 };
}

export interface InferredGraphResult {
  edges: StudioEdge[];
  nodes: NodeLayer;
  inferredCount: number;
}

/**
 * Derive symmetric graph edges (`StudioEdge[]` + synced `armyAdj`/`fleetAdj`) and
 * `LAND <-> COAST` province types directly from rendered polygon contacts (Mode B).
 */
export function inferGraphFromBorders(
  nodes: NodeLayer,
  geometry: GeometryLayer,
): InferredGraphResult {
  const ids = Object.keys(nodes.provinces).sort();
  const ringsMap = new Map<string, Point[][]>();
  const boxes = new Map<
    string,
    { minX: number; minY: number; maxX: number; maxY: number }
  >();
  for (const id of ids) {
    const rings = parseMultiPolygonPath(geometry.provinces[id]?.path ?? '');
    if (rings.length > 0) {
      ringsMap.set(id, rings);
      boxes.set(id, bboxOf(rings));
    }
  }

  const pairs: [string, string][] = [];
  const touchesSea = new Set<string>();
  for (let i = 0; i < ids.length; i++) {
    const a = ids[i];
    const rA = ringsMap.get(a);
    const bA = boxes.get(a);
    if (!rA || !bA) continue;
    for (let j = i + 1; j < ids.length; j++) {
      const b = ids[j];
      const rB = ringsMap.get(b);
      const bB = boxes.get(b);
      if (!rB || !bB) continue;
      if (
        bA.minX > bB.maxX ||
        bA.maxX < bB.minX ||
        bA.minY > bB.maxY ||
        bA.maxY < bB.minY
      ) {
        continue;
      }
      if (sharedRingsOverlap(rA, rB) < 6) continue;
      pairs.push([a, b]);
      if (nodes.provinces[a].type === 'SEA') touchesSea.add(b);
      if (nodes.provinces[b].type === 'SEA') touchesSea.add(a);
    }
  }

  const nextProvs: Record<string, ProvinceNodeDef> = {};
  for (const id of ids) {
    const prov = nodes.provinces[id];
    const nextType =
      prov.type === 'SEA' || prov.type === 'IMPASSABLE'
        ? prov.type
        : touchesSea.has(id)
          ? 'COAST'
          : 'LAND';
    nextProvs[id] = {
      ...prov,
      type: nextType,
      coasts: nextType === 'COAST' ? prov.coasts : [],
      armyAdj: [],
      fleetAdj: {},
    };
  }

  const edges: StudioEdge[] = [];
  for (const [a, b] of pairs) {
    const pa = nextProvs[a];
    const pb = nextProvs[b];
    const mode =
      pa.type === 'IMPASSABLE' || pb.type === 'IMPASSABLE'
        ? 'border'
        : pa.type === 'SEA' || pb.type === 'SEA'
          ? 'fleet'
          : pa.type === 'COAST' && pb.type === 'COAST'
            ? 'both'
            : 'army';
    edges.push({ id: `e_${a}_${b}`, from: a, to: b, mode });
    if (mode === 'army' || mode === 'both') {
      if (!pa.armyAdj.includes(b)) pa.armyAdj.push(b);
      if (!pb.armyAdj.includes(a)) pb.armyAdj.push(a);
    }
    if (mode === 'fleet' || mode === 'both') {
      const fa = pa.fleetAdj[''] ?? [];
      const fb = pb.fleetAdj[''] ?? [];
      if (!fa.includes(b)) pa.fleetAdj = { ...pa.fleetAdj, '': [...fa, b] };
      if (!fb.includes(a)) pb.fleetAdj = { ...pb.fleetAdj, '': [...fb, a] };
    }
  }

  return {
    edges,
    nodes: { ...nodes, provinces: nextProvs },
    inferredCount: edges.length,
  };
}
