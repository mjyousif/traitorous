import { Delaunay } from 'd3-delaunay';
import type { Point } from '../../types/mapPack';
import { defaultEdgeModeFor } from './planarGraph';
import { parseMultiPolygonPath } from './polygonPaths';
import type { StudioDraft, StudioEdge } from './studioTypes';
import { findTouchingProvinces } from './touchingProvinces';
import { indexPolygons, isPointInIndexedPolygons } from './worldCrop/costGrid';
import { generateVoronoiEdges } from './worldCrop/silhouetteEdges';
import { pointInRing } from './worldCrop/silhouetteGeometry';
import type { ProjectedPolygon, SilhouetteNode } from './worldCrop/types';

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function failsGabrielDisk(
  i: number,
  j: number,
  pts: { id: string; pt: Point; isSea: boolean; isImpassable: boolean }[],
  family: 'land' | 'sea',
): boolean {
  const a = pts[i].pt;
  const b = pts[j].pt;
  for (let k = 0; k < pts.length; k++) {
    if (k === i || k === j) continue;
    const other = pts[k];
    const inFamily = family === 'land' ? !other.isSea : other.isSea;
    if (!inFamily) continue;
    const dot =
      (a.x - other.pt.x) * (b.x - other.pt.x) +
      (a.y - other.pt.y) * (b.y - other.pt.y);
    if (dot < 0) return true;
  }
  return false;
}

function isInsideUnseededLake(
  pt: Point,
  unseededLakeHoles: {
    ring: Point[];
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  }[],
): boolean {
  for (const h of unseededLakeHoles) {
    if (pt.x < h.minX || pt.x > h.maxX || pt.y < h.minY || pt.y > h.maxY) {
      continue;
    }
    if (pointInRing(pt, h.ring)) return true;
  }
  return false;
}

/**
 * Derive `land/coast ↔ sea` adjacencies strictly from rendered province
 * coastline segments so inland provinces can never teleport through a coastal
 * neighbor to reach a sea zone, and unseeded inland lakes never connect to
 * distant oceans.
 */
function inferLandSeaEdgesFromCoastlines(
  draft: StudioDraft,
  landPolygons: ProjectedPolygon[],
): [string, string][] {
  const provs = draft.nodes.provinces;
  const seaNodes = Object.keys(provs)
    .filter((id) => provs[id].type === 'SEA' && draft.nodePositions[id])
    .map((id) => ({
      id,
      pt: draft.nodePositions[id],
      rings: parseMultiPolygonPath(draft.geometry.provinces[id]?.path ?? ''),
    }));
  if (seaNodes.length === 0) return [];
  const anySeaHasRings = seaNodes.some((s) => s.rings.length > 0);

  const seaContainsWaterPt = (rings: Point[][], pt: Point): boolean => {
    for (const ring of rings) {
      if (pointInRing(pt, ring)) return true;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const lenSq = dx * dx + dy * dy;
        const t =
          lenSq > 1e-6
            ? Math.max(
                0,
                Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq),
              )
            : 0;
        if (Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy)) <= 4) {
          return true;
        }
      }
    }
    return false;
  };

  const indexedLand = indexPolygons(landPolygons);
  const unseededLakeHoles: {
    ring: Point[];
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  }[] = [];

  for (const poly of landPolygons) {
    for (const hole of poly.holes) {
      if (hole.length < 3) continue;
      const hasSeaNode = seaNodes.some((s) => pointInRing(s.pt, hole));
      if (hasSeaNode) continue;
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const p of hole) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      unseededLakeHoles.push({ ring: hole, minX, minY, maxX, maxY });
    }
  }

  const probeDist = 2.5;
  const minCoastLength = 4;
  const maxSampleStep = 12;
  const pairs: [string, string][] = [];
  const vb = draft.manifest.viewBox;
  const inViewBox = (p: Point) =>
    p.x > vb.x && p.x < vb.x + vb.width && p.y > vb.y && p.y < vb.y + vb.height;

  for (const pid of Object.keys(provs)) {
    const prov = provs[pid];
    if (prov.type === 'SEA' || prov.type === 'IMPASSABLE') continue;
    const geom = draft.geometry.provinces[pid];
    if (!geom?.path) continue;
    const rings = parseMultiPolygonPath(geom.path);
    const coastLenBySea = new Map<string, number>();

    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const p1 = ring[i];
        const p2 = ring[(i + 1) % ring.length];
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const segLen = Math.hypot(dx, dy);
        if (segLen < 0.5) continue;

        const nx = -dy / segLen;
        const ny = dx / segLen;
        const steps = Math.max(1, Math.ceil(segLen / maxSampleStep));
        const subLen = segLen / steps;

        for (let s = 0; s < steps; s++) {
          const t = (s + 0.5) / steps;
          const mx = p1.x + dx * t;
          const my = p1.y + dy * t;
          const w1: Point = { x: mx + nx * probeDist, y: my + ny * probeDist };
          const w2: Point = { x: mx - nx * probeDist, y: my - ny * probeDist };
          const w1IsWater = !isPointInIndexedPolygons(w1, indexedLand);
          const w2IsWater = !isPointInIndexedPolygons(w2, indexedLand);
          if (w1IsWater === w2IsWater) continue;

          const waterPt = w1IsWater ? w1 : w2;
          if (!inViewBox(waterPt)) continue;
          if (isInsideUnseededLake(waterPt, unseededLakeHoles)) continue;

          let bestSeaId: string | null = null;
          let bestDistSq = Number.POSITIVE_INFINITY;
          for (const sea of seaNodes) {
            if (anySeaHasRings) {
              if (!seaContainsWaterPt(sea.rings, waterPt)) continue;
            }
            const dSq =
              (waterPt.x - sea.pt.x) ** 2 + (waterPt.y - sea.pt.y) ** 2;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestSeaId = sea.id;
            }
          }
          if (!bestSeaId) continue;
          coastLenBySea.set(
            bestSeaId,
            (coastLenBySea.get(bestSeaId) ?? 0) + subLen,
          );
        }
      }
    }

    for (const [seaId, len] of coastLenBySea) {
      if (len >= minCoastLength) {
        pairs.push([pid, seaId]);
      }
    }
  }

  return pairs;
}

function buildEdgesFromPairs(
  draft: StudioDraft,
  rawPairs: [string, string][],
): StudioEdge[] {
  const provs = draft.nodes.provinces;
  const seaAdjacent = new Set<string>();
  const deduped: [string, string][] = [];
  const seen = new Set<string>();

  for (const [rawA, rawB] of rawPairs) {
    if (rawA === rawB || !provs[rawA] || !provs[rawB]) continue;
    const [a, b] = rawA < rawB ? [rawA, rawB] : [rawB, rawA];
    const k = pairKey(a, b);
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push([a, b]);
    const pa = provs[a];
    const pb = provs[b];
    if (pa.type === 'SEA' && pb.type !== 'SEA' && pb.type !== 'IMPASSABLE') {
      seaAdjacent.add(b);
    }
    if (pb.type === 'SEA' && pa.type !== 'SEA' && pa.type !== 'IMPASSABLE') {
      seaAdjacent.add(a);
    }
  }

  const effectiveProv = (id: string) => {
    const p = provs[id];
    if (p.type === 'LAND' && seaAdjacent.has(id)) {
      return { ...p, type: 'COAST' as const };
    }
    return p;
  };

  const edges: StudioEdge[] = [];
  for (const [a, b] of deduped) {
    const mode = defaultEdgeModeFor(effectiveProv(a), effectiveProv(b));
    if (!mode) continue;
    edges.push({ id: `e_${a}_${b}`, from: a, to: b, mode });
  }
  return edges.sort((x, y) => x.id.localeCompare(y.id));
}

/**
 * Build a fallback land mask from rendered non-SEA province polygons (plus any
 * path-based impassable shapes) so reloaded maps without `lockedSilhouette`
 * still use exact polygon-contact and coastline-segment edge inference.
 */
function buildLandMaskFromGeometry(draft: StudioDraft): ProjectedPolygon[] {
  const polys: ProjectedPolygon[] = [];
  for (const [pid, prov] of Object.entries(draft.nodes.provinces)) {
    if (prov.type === 'SEA') continue;
    const path = draft.geometry.provinces[pid]?.path;
    if (!path?.trim()) continue;
    for (const ring of parseMultiPolygonPath(path)) {
      if (ring.length >= 3) {
        polys.push({ outer: ring, holes: [] });
      }
    }
  }
  for (const shape of draft.geometry.impassableShapes) {
    if (shape.kind === 'path' && shape.geometry.trim()) {
      for (const ring of parseMultiPolygonPath(shape.geometry)) {
        if (ring.length >= 3) {
          polys.push({ outer: ring, holes: [] });
        }
      }
    }
  }
  return polys;
}

/**
 * Generate a clean, planar adjacency edge set for the current Studio draft:
 * - **With rendered polygons or locked silhouette**: derives
 *   `land/coast ↔ land/coast` edges strictly from touching rendered province
 *   polygons, `land/coast ↔ sea` edges strictly from actual province coastline
 *   segments (ignoring unseeded inland lakes), and `sea ↔ sea` edges via
 *   Gabriel-filtered Voronoi rays against the vector land mask.
 * - **No polygons yet**: runs planar Delaunay with same-family Gabriel disk
 *   filtering on `draft.nodePositions`.
 */
export function generateStudioEdgesForDraft(draft: StudioDraft): {
  edges: StudioEdge[];
  summary: string;
} {
  const provIds = Object.keys(draft.nodes.provinces).filter((id) =>
    Boolean(draft.nodePositions[id]),
  );
  if (provIds.length < 2) {
    return {
      edges: [],
      summary: 'Place at least 2 provinces to generate edges.',
    };
  }

  const hasLockedSilhouette = Boolean(
    draft.lockedSilhouette && draft.lockedSilhouette.landPolygons.length > 0,
  );
  const hasPolygons = provIds.some((id) =>
    Boolean(draft.geometry.provinces[id]?.path?.trim()),
  );

  if (hasLockedSilhouette || hasPolygons) {
    const landPolygons =
      hasLockedSilhouette && draft.lockedSilhouette
        ? draft.lockedSilhouette.landPolygons
        : buildLandMaskFromGeometry(draft);
    const provs = draft.nodes.provinces;
    const pairList: [string, string][] = [];

    if (hasPolygons) {
      const indexedLand = indexPolygons(landPolygons);
      const seaTouchOverWater = (idA: string, idB: string): boolean => {
        const rA = parseMultiPolygonPath(
          draft.geometry.provinces[idA]?.path ?? '',
        );
        const rB = parseMultiPolygonPath(
          draft.geometry.provinces[idB]?.path ?? '',
        );
        let waterOverlap = 0;
        for (const polyA of rA) {
          for (const polyB of rB) {
            for (let i = 0; i < polyA.length; i++) {
              const a1 = polyA[i];
              const a2 = polyA[(i + 1) % polyA.length];
              const da = Math.hypot(a2.x - a1.x, a2.y - a1.y);
              if (da < 1) continue;
              const ux = (a2.x - a1.x) / da;
              const uy = (a2.y - a1.y) / da;
              for (let j = 0; j < polyB.length; j++) {
                const b1 = polyB[j];
                const b2 = polyB[(j + 1) % polyB.length];
                const db = Math.hypot(b2.x - b1.x, b2.y - b1.y);
                if (db < 1) continue;
                const cross = Math.abs(
                  ux * ((b2.y - b1.y) / db) - uy * ((b2.x - b1.x) / db),
                );
                if (cross > 0.25) continue;
                const t1 = (b1.x - a1.x) * ux + (b1.y - a1.y) * uy;
                const t2 = (b2.x - a1.x) * ux + (b2.y - a1.y) * uy;
                const lo = Math.max(0, Math.min(t1, t2));
                const hi = Math.min(da, Math.max(t1, t2));
                if (hi - lo <= 1) continue;
                const mid = {
                  x: a1.x + ((lo + hi) / 2) * ux,
                  y: a1.y + ((lo + hi) / 2) * uy,
                };
                const bx = b2.x - b1.x;
                const by = b2.y - b1.y;
                const tB = Math.max(
                  0,
                  Math.min(
                    1,
                    ((mid.x - b1.x) * bx + (mid.y - b1.y) * by) / (db * db),
                  ),
                );
                const dist = Math.hypot(
                  mid.x - (b1.x + tB * bx),
                  mid.y - (b1.y + tB * by),
                );
                if (
                  dist <= 4.5 &&
                  !isPointInIndexedPolygons(mid, indexedLand)
                ) {
                  waterOverlap += hi - lo;
                  if (waterOverlap >= 6) return true;
                }
              }
            }
          }
        }
        return false;
      };

      for (const [a, b] of findTouchingProvinces(draft.nodes, draft.geometry)) {
        const pa = provs[a];
        const pb = provs[b];
        if (!pa || !pb) continue;
        if (pa.type !== 'SEA' && pb.type !== 'SEA') {
          pairList.push([a, b]);
        } else if (
          pa.type === 'SEA' &&
          pb.type === 'SEA' &&
          seaTouchOverWater(a, b)
        ) {
          pairList.push([a, b]);
        }
      }
      pairList.push(...inferLandSeaEdgesFromCoastlines(draft, landPolygons));
    }

    if (!hasPolygons) {
      const silNodes: SilhouetteNode[] = provIds.map((id) => {
        const p = provs[id];
        const pt = draft.nodePositions[id];
        return {
          id,
          x: pt.x,
          y: pt.y,
          type:
            p.type === 'SEA'
              ? 'sea'
              : p.type === 'IMPASSABLE'
                ? 'impassable'
                : 'land',
          is_supply_center: p.isSupplyCenter,
        };
      });
      const rayEdges = generateVoronoiEdges(
        silNodes,
        draft.manifest.viewBox,
        landPolygons,
      );
      for (const [a, b] of rayEdges) {
        const pa = provs[a];
        const pb = provs[b];
        if (!pa || !pb) continue;
        pairList.push([a, b]);
      }
    }

    const edges = buildEdgesFromPairs(draft, pairList);
    return {
      edges,
      summary: `Generated ${edges.length} border-aware edges from polygon contacts & coastline segments.`,
    };
  }

  // Custom Scratch: planar Delaunay with same-family Gabriel disk filtering.
  const entries = provIds.map((id) => {
    const p = draft.nodes.provinces[id];
    return {
      id,
      pt: draft.nodePositions[id],
      isSea: p.type === 'SEA',
      isImpassable: p.type === 'IMPASSABLE',
    };
  });
  const delaunay = Delaunay.from(
    entries,
    (e) => e.pt.x,
    (e) => e.pt.y,
  );
  const vb = draft.manifest.viewBox;
  const voronoi = delaunay.voronoi([
    vb.x,
    vb.y,
    vb.x + vb.width,
    vb.y + vb.height,
  ]);
  const pairList: [string, string][] = [];
  for (let i = 0; i < entries.length; i++) {
    for (const j of voronoi.neighbors(i)) {
      if (j <= i) continue;
      const a = entries[i];
      const b = entries[j];
      if (!a.isSea && !b.isSea) {
        if (failsGabrielDisk(i, j, entries, 'land')) continue;
      } else if (a.isSea && b.isSea) {
        if (failsGabrielDisk(i, j, entries, 'sea')) continue;
      }
      pairList.push([a.id, b.id]);
    }
  }
  const edges = buildEdgesFromPairs(draft, pairList);
  return {
    edges,
    summary: `Generated ${edges.length} planar edges from province positions.`,
  };
}
