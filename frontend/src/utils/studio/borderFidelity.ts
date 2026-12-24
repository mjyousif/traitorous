import type { GeometryLayer, NodeLayer, Point } from '../../types/mapPack';
import { parseMultiPolygonPath } from './polygonGenerator';
import type { StudioEdge } from './studioTypes';

export interface BorderFidelityReport {
  missingBorders: [string, string][];
  phantomBorders: [string, string][];
  canonicalEdgeCount: number;
  matchedEdgeCount: number;
}

interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function multiPolyBBox(rings: Point[][], pad = 6): BBox {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const ring of rings) {
    for (const p of ring) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
  };
}

function boxesOverlap(a: BBox, b: BBox): boolean {
  return (
    a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY
  );
}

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
  const tol = 4.5;
  const da = Math.hypot(a2.x - a1.x, a2.y - a1.y);
  if (da < 1) return 0;
  const ux = (a2.x - a1.x) / da;
  const uy = (a2.y - a1.y) / da;
  const db = Math.hypot(b2.x - b1.x, b2.y - b1.y);
  if (db < 1) return 0;

  // Require near-parallel / collinear orientation (|cross| small)
  const cross = Math.abs(ux * ((b2.y - b1.y) / db) - uy * ((b2.x - b1.x) / db));
  if (cross > 0.25) return 0;

  const t1 = (b1.x - a1.x) * ux + (b1.y - a1.y) * uy;
  const t2 = (b2.x - a1.x) * ux + (b2.y - a1.y) * uy;
  const lo = Math.max(0, Math.min(t1, t2));
  const hi = Math.min(da, Math.max(t1, t2));
  if (hi - lo <= 1) return 0;

  const midT = (lo + hi) / 2;
  const midPt = { x: a1.x + midT * ux, y: a1.y + midT * uy };
  if (ptToSegDist(midPt, b1, b2) > tol) return 0;
  return hi - lo;
}

function sharedBorderLength(ringsA: Point[][], ringsB: Point[][]): number {
  let total = 0;
  for (const polyA of ringsA) {
    for (const polyB of ringsB) {
      for (let i = 0; i < polyA.length; i++) {
        const a1 = polyA[i];
        const a2 = polyA[(i + 1) % polyA.length];
        for (let j = 0; j < polyB.length; j++) {
          const b1 = polyB[j];
          const b2 = polyB[(j + 1) % polyB.length];
          total += sharedSegmentOverlap(a1, a2, b1, b2);
          if (total >= 6) return total;
        }
      }
    }
  }
  return total;
}

export interface BorderFidelityOptions {
  /** Skip SEA↔LAND / SEA↔COAST pairs (used on locked-silhouette maps where convex sea cells render behind land). */
  ignoreSeaLandMismatches?: boolean;
}

/** Audit whether rendered borders match canonical graph edges (missing vs. phantom borders). */
export function auditBorderFidelity(
  nodes: NodeLayer,
  edges: StudioEdge[],
  geometry: GeometryLayer,
  options: BorderFidelityOptions = {},
): BorderFidelityReport {
  const ignoreSeaLand = Boolean(options.ignoreSeaLandMismatches);
  const isSeaLandPair = (a: string, b: string) => {
    const ta = nodes.provinces[a]?.type;
    const tb = nodes.provinces[b]?.type;
    return (ta === 'SEA' && tb !== 'SEA') || (tb === 'SEA' && ta !== 'SEA');
  };
  const navIds = Object.keys(nodes.provinces)
    .filter((id) => nodes.provinces[id].type !== 'IMPASSABLE')
    .sort();
  const polys = new Map<string, Point[][]>();
  const boxes = new Map<string, BBox>();
  for (const id of navIds) {
    const rings = parseMultiPolygonPath(geometry.provinces[id]?.path ?? '');
    if (rings.length > 0) {
      polys.set(id, rings);
      boxes.set(id, multiPolyBBox(rings));
    }
  }

  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const canonicalSet = new Set<string>();
  for (const e of edges) {
    if (e.mode === 'border') continue;
    const pa = nodes.provinces[e.from];
    const pb = nodes.provinces[e.to];
    if (!pa || !pb || pa.type === 'IMPASSABLE' || pb.type === 'IMPASSABLE') {
      continue;
    }
    if (ignoreSeaLand && isSeaLandPair(e.from, e.to)) {
      continue;
    }
    canonicalSet.add(pairKey(e.from, e.to));
  }

  const touchingSet = new Set<string>();
  const phantomBorders: [string, string][] = [];
  for (let i = 0; i < navIds.length; i++) {
    const a = navIds[i];
    const polyA = polys.get(a);
    const boxA = boxes.get(a);
    if (!polyA || !boxA) continue;
    for (let j = i + 1; j < navIds.length; j++) {
      const b = navIds[j];
      const polyB = polys.get(b);
      const boxB = boxes.get(b);
      if (!polyB || !boxB || !boxesOverlap(boxA, boxB)) continue;
      if (ignoreSeaLand && isSeaLandPair(a, b)) continue;
      if (sharedBorderLength(polyA, polyB) >= 6) {
        const k = pairKey(a, b);
        touchingSet.add(k);
        if (!canonicalSet.has(k)) {
          phantomBorders.push([a, b]);
        }
      }
    }
  }

  const missingBorders: [string, string][] = [];
  for (const k of Array.from(canonicalSet).sort()) {
    if (!touchingSet.has(k)) {
      const [a, b] = k.split('|');
      missingBorders.push([a, b]);
    }
  }

  return {
    missingBorders,
    phantomBorders,
    canonicalEdgeCount: canonicalSet.size,
    matchedEdgeCount: canonicalSet.size - missingBorders.length,
  };
}
