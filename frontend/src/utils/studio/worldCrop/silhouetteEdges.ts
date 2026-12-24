import { Delaunay } from 'd3-delaunay';
import type { MapViewBox, Point } from '../../../types/mapPack';
import { segmentsCross } from '../planarGraph';
import type { ProjectedPolygon, SilhouetteEdge, SilhouetteNode } from './types';

function pointInRingLocal(pt: Point, ring: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function isLandAt(pt: Point, landPolygons: ProjectedPolygon[]): boolean {
  for (const poly of landPolygons) {
    if (!pointInRingLocal(pt, poly.outer)) continue;
    let inHole = false;
    for (const hole of poly.holes) {
      if (pointInRingLocal(pt, hole)) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

function segmentTerrainStats(
  a: Point,
  b: Point,
  landPolygons: ProjectedPolygon[],
  samples: number,
): { landCount: number; seaCount: number } {
  let landCount = 0;
  let seaCount = 0;
  for (let s = 1; s < samples; s++) {
    const t = s / samples;
    const pt = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    if (isLandAt(pt, landPolygons)) landCount++;
    else seaCount++;
  }
  return { landCount, seaCount };
}

function landSeaRayCrossesInterveningLand(
  landNode: Point,
  seaNode: Point,
  landPolygons: ProjectedPolygon[],
  samples: number,
): boolean {
  let sawSea = false;
  let reentryLandRun = 0;
  for (let s = 1; s < samples; s++) {
    const t = s / samples;
    const pt = {
      x: landNode.x + (seaNode.x - landNode.x) * t,
      y: landNode.y + (seaNode.y - landNode.y) * t,
    };
    const isLand = isLandAt(pt, landPolygons);
    if (!isLand) {
      sawSea = true;
      reentryLandRun = 0;
    } else if (sawSea) {
      reentryLandRun++;
      if (reentryLandRun >= 2) return true;
    }
  }
  return false;
}

function coastalWaterOwnedByOtherSea(
  landNode: SilhouetteNode,
  targetSea: SilhouetteNode,
  seaNodes: SilhouetteNode[],
  landPolygons: ProjectedPolygon[],
  samples: number,
): boolean {
  if (seaNodes.length < 2) return false;
  let coastalPt: Point | null = null;
  for (let s = 1; s < samples; s++) {
    const t = s / samples;
    const pt = {
      x: landNode.x + (targetSea.x - landNode.x) * t,
      y: landNode.y + (targetSea.y - landNode.y) * t,
    };
    if (!isLandAt(pt, landPolygons)) {
      coastalPt = pt;
      break;
    }
  }
  if (!coastalPt) return false;
  const targetDistSq =
    (coastalPt.x - targetSea.x) ** 2 + (coastalPt.y - targetSea.y) ** 2;
  for (const sea of seaNodes) {
    if (sea.id === targetSea.id) continue;
    const dSq = (coastalPt.x - sea.x) ** 2 + (coastalPt.y - sea.y) ** 2;
    if (dSq < targetDistSq - 1e-6) return true;
  }
  return false;
}

/**
 * Generate a crossing-free (planar) set of adjacency edges from the Voronoi/Delaunay
 * triangulation of `nodes`, filtered against the clipped vector `landPolygons` so
 * land-land edges don't jump open water, sea-sea edges don't jump landmasses, and
 * land-sea edges don't jump across an intervening island/peninsula.
 */
export function generateVoronoiEdges(
  nodes: SilhouetteNode[],
  viewBox: MapViewBox,
  landPolygons: ProjectedPolygon[],
): SilhouetteEdge[] {
  if (nodes.length < 2) return [];
  const delaunay = Delaunay.from(
    nodes,
    (n) => n.x,
    (n) => n.y,
  );
  const voronoi = delaunay.voronoi([
    viewBox.x,
    viewBox.y,
    viewBox.x + viewBox.width,
    viewBox.y + viewBox.height,
  ]);
  const edges: SilhouetteEdge[] = [];
  const edgeIndices: [number, number][] = [];
  const seen = new Set<string>();

  const seaNodes = nodes.filter((n) => n.type === 'sea');
  const pairKey = (i: number, j: number) => (i < j ? `${i}|${j}` : `${j}|${i}`);
  const failsGabrielDisk = (
    i: number,
    j: number,
    a: SilhouetteNode,
    b: SilhouetteNode,
    family: 'land' | 'sea',
  ): boolean => {
    for (let k = 0; k < nodes.length; k++) {
      if (k === i || k === j) continue;
      const other = nodes[k];
      const inFamily =
        family === 'land'
          ? other.type === 'land' || other.type === 'impassable'
          : other.type === 'sea';
      if (!inFamily) continue;
      const dot =
        (a.x - other.x) * (b.x - other.x) + (a.y - other.y) * (b.y - other.y);
      if (dot < 0) return true;
    }
    return false;
  };
  const isValidSegment = (
    i: number,
    j: number,
    a: SilhouetteNode,
    b: SilhouetteNode,
  ): boolean => {
    if (a.type === 'impassable' || b.type === 'impassable') return false;
    if (a.type === 'land' && b.type === 'land') {
      if (failsGabrielDisk(i, j, a, b, 'land')) return false;
    } else if (a.type === 'sea' && b.type === 'sea') {
      if (failsGabrielDisk(i, j, a, b, 'sea')) return false;
    }
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const adaptiveSamples = Math.max(24, Math.ceil(dist / 6));
    const { landCount, seaCount } = segmentTerrainStats(
      a,
      b,
      landPolygons,
      adaptiveSamples,
    );
    const total = adaptiveSamples - 1;
    if (a.type === 'land' && b.type === 'land') {
      return seaCount / total <= 0.15;
    }
    if (a.type === 'sea' && b.type === 'sea') {
      return landCount === 0;
    }
    if (a.type === 'land' && b.type === 'sea') {
      return (
        !landSeaRayCrossesInterveningLand(
          a,
          b,
          landPolygons,
          adaptiveSamples,
        ) &&
        !coastalWaterOwnedByOtherSea(
          a,
          b,
          seaNodes,
          landPolygons,
          adaptiveSamples,
        )
      );
    }
    if (a.type === 'sea' && b.type === 'land') {
      return (
        !landSeaRayCrossesInterveningLand(
          b,
          a,
          landPolygons,
          adaptiveSamples,
        ) &&
        !coastalWaterOwnedByOtherSea(
          b,
          a,
          seaNodes,
          landPolygons,
          adaptiveSamples,
        )
      );
    }
    return true;
  };

  const oppositeVertices = new Map<string, number[]>();
  const { triangles } = delaunay;
  for (let t = 0; t < triangles.length; t += 3) {
    const i0 = triangles[t];
    const i1 = triangles[t + 1];
    const i2 = triangles[t + 2];
    const tri: [number, number, number][] = [
      [i0, i1, i2],
      [i1, i2, i0],
      [i2, i0, i1],
    ];
    for (const [u, v, opp] of tri) {
      const k = pairKey(u, v);
      const list = oppositeVertices.get(k);
      if (list) list.push(opp);
      else oppositeVertices.set(k, [opp]);
    }
  }

  const rejectedEdges: [number, number][] = [];

  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    if (a.type === 'impassable') continue;
    for (const j of voronoi.neighbors(i)) {
      if (j <= i) continue;
      const b = nodes[j];
      if (b.type === 'impassable') continue;
      const key = pairKey(i, j);
      if (seen.has(key)) continue;

      if (isValidSegment(i, j, a, b)) {
        seen.add(key);
        edges.push([a.id, b.id]);
        edgeIndices.push([i, j]);
      } else {
        rejectedEdges.push([i, j]);
      }
    }
  }

  for (const [i, j] of rejectedEdges) {
    const opps = oppositeVertices.get(pairKey(i, j));
    if (!opps || opps.length !== 2) continue;
    const [cIdx, dIdx] = opps;
    if (cIdx === dIdx) continue;
    const key = pairKey(cIdx, dIdx);
    if (seen.has(key)) continue;
    const c = nodes[cIdx];
    const d = nodes[dIdx];
    if (c.type !== d.type || c.type === 'impassable') continue;
    if (!isValidSegment(cIdx, dIdx, c, d)) continue;
    const crosses = edgeIndices.some(([eu, ev]) => {
      if (eu === cIdx || ev === cIdx || eu === dIdx || ev === dIdx) {
        return false;
      }
      return segmentsCross(c, d, nodes[eu], nodes[ev]);
    });
    if (crosses) continue;
    seen.add(key);
    edges.push([c.id, d.id]);
    edgeIndices.push([cIdx, dIdx]);
  }

  return edges;
}
