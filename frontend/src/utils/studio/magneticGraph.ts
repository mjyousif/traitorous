import type { MapViewBox, Point } from '../../types/mapPack';
import { parseMultiPolygonPath } from './polygonPaths';
import type {
  StudioDraft,
  StudioReferenceUnderlayVisibility,
} from './studioTypes';
import type { ProjectedLine } from './worldCrop/types';

export type MagneticFeatureKind =
  'province' | 'coastline' | 'border' | 'river' | 'admin1' | 'frame';

export const FEATURE_WEIGHT: Record<MagneticFeatureKind, number> = {
  province: 0.14,
  coastline: 0.18,
  border: 0.22,
  frame: 0.24,
  river: 0.26,
  admin1: 0.26,
};

const MAX_SEGMENT_LEN = 26;
const WELD_GRID = 1.5;
const BRIDGE_RADIUS = 10;
export const SPATIAL_CELL = 36;

export interface MagneticEdge {
  to: number;
  cost: number;
}

export interface MagneticSegmentRef {
  a: number;
  b: number;
  weight: number;
  kind: MagneticFeatureKind;
}

export interface MagneticGraph {
  nodes: Point[];
  adj: MagneticEdge[][];
  segments: MagneticSegmentRef[];
  segmentCells: Map<string, number[]>;
  nodeCells: Map<string, number[]>;
}

export interface BuildMagneticGraphOptions {
  underlays?: Partial<StudioReferenceUnderlayVisibility>;
  includeProvinces?: boolean;
  includeFrame?: boolean;
}

export function cellKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

export function pointToCell(pt: Point): [number, number] {
  return [Math.floor(pt.x / SPATIAL_CELL), Math.floor(pt.y / SPATIAL_CELL)];
}

function buildFrameRing(vb: MapViewBox): Point[] {
  return [
    { x: vb.x, y: vb.y },
    { x: vb.x + vb.width, y: vb.y },
    { x: vb.x + vb.width, y: vb.y + vb.height },
    { x: vb.x, y: vb.y + vb.height },
  ];
}

/**
 * Builds an indexed vector graph of nearby lines (already-drawn provinces,
 * locked coastlines, Natural Earth borders/rivers, and the map frame) so
 * pointer movement can snap and live-route segments in under a millisecond.
 */
export function buildMagneticGraph(
  draft: StudioDraft,
  options: BuildMagneticGraphOptions = {},
): MagneticGraph {
  const underlays: StudioReferenceUnderlayVisibility = {
    coastline: options.underlays?.coastline ?? true,
    rivers: options.underlays?.rivers ?? true,
    borders: options.underlays?.borders ?? true,
    admin1: options.underlays?.admin1 ?? true,
  };
  const includeProvinces = options.includeProvinces ?? true;
  const includeFrame = options.includeFrame ?? true;

  const nodes: Point[] = [];
  const adj: MagneticEdge[][] = [];
  const segments: MagneticSegmentRef[] = [];
  const weldMap = new Map<string, number>();
  const edgeBest = new Map<string, number>();

  const getOrAddNode = (pt: Point): number => {
    const wx = Math.round(pt.x / WELD_GRID);
    const wy = Math.round(pt.y / WELD_GRID);
    const key = `${wx},${wy}`;
    const existing = weldMap.get(key);
    if (existing !== undefined) return existing;
    const idx = nodes.length;
    nodes.push({
      x: Math.round(pt.x * 10) / 10,
      y: Math.round(pt.y * 10) / 10,
    });
    adj.push([]);
    weldMap.set(key, idx);
    return idx;
  };

  const addGraphEdge = (
    u: number,
    v: number,
    weight: number,
    kind?: MagneticFeatureKind,
  ) => {
    if (u === v) return;
    const a = Math.min(u, v);
    const b = Math.max(u, v);
    const dist = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);
    if (dist < 0.25) return;
    const cost = dist * weight;
    const key = `${a}|${b}`;
    const prev = edgeBest.get(key);
    if (prev !== undefined && prev <= cost) return;
    edgeBest.set(key, cost);
    adj[a].push({ to: b, cost });
    adj[b].push({ to: a, cost });
    if (kind) {
      segments.push({ a, b, weight, kind });
    }
  };

  const addPolyline = (
    pts: ProjectedLine,
    closed: boolean,
    kind: MagneticFeatureKind,
  ) => {
    if (pts.length < 2) return;
    const weight = FEATURE_WEIGHT[kind];
    const count = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % pts.length];
      const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (len < 0.5) continue;
      const steps = Math.max(1, Math.ceil(len / MAX_SEGMENT_LEN));
      let prevIdx = getOrAddNode(p1);
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const curPt =
          s === steps
            ? p2
            : {
                x: p1.x + (p2.x - p1.x) * t,
                y: p1.y + (p2.y - p1.y) * t,
              };
        const curIdx = getOrAddNode(curPt);
        addGraphEdge(prevIdx, curIdx, weight, kind);
        prevIdx = curIdx;
      }
    }
  };

  if (includeProvinces) {
    for (const geom of Object.values(draft.geometry.provinces)) {
      for (const ring of parseMultiPolygonPath(geom.path)) {
        addPolyline(ring, true, 'province');
      }
    }
    for (const shape of draft.geometry.impassableShapes) {
      if (shape.kind === 'path') {
        for (const ring of parseMultiPolygonPath(shape.geometry)) {
          addPolyline(ring, true, 'province');
        }
      }
    }
  }

  const sil = draft.lockedSilhouette;
  if (sil) {
    if (underlays.coastline) {
      for (const poly of sil.landPolygons) {
        addPolyline(poly.outer, true, 'coastline');
        for (const hole of poly.holes) {
          addPolyline(hole, true, 'coastline');
        }
      }
    }
    if (underlays.borders && sil.borderLines) {
      for (const line of sil.borderLines) addPolyline(line, false, 'border');
    }
    if (underlays.admin1 && sil.admin1Lines) {
      for (const line of sil.admin1Lines) addPolyline(line, false, 'admin1');
    }
    if (underlays.rivers && sil.riverLines) {
      for (const line of sil.riverLines) addPolyline(line, false, 'river');
    }
  }

  if (includeFrame) {
    addPolyline(buildFrameRing(draft.manifest.viewBox), true, 'frame');
  }

  const nodeCells = new Map<string, number[]>();
  for (let i = 0; i < nodes.length; i++) {
    const [cx, cy] = pointToCell(nodes[i]);
    const key = cellKey(cx, cy);
    const bucket = nodeCells.get(key);
    if (bucket) bucket.push(i);
    else nodeCells.set(key, [i]);
  }

  const bridgeSq = BRIDGE_RADIUS * BRIDGE_RADIUS;
  for (let i = 0; i < nodes.length; i++) {
    const p = nodes[i];
    const [cx, cy] = pointToCell(p);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = nodeCells.get(cellKey(cx + dx, cy + dy));
        if (!bucket) continue;
        for (const j of bucket) {
          if (j <= i) continue;
          const q = nodes[j];
          const dSq = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
          if (dSq <= bridgeSq) {
            addGraphEdge(i, j, 0.85);
          }
        }
      }
    }
  }

  const segmentCells = new Map<string, number[]>();
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const seg = segments[sIdx];
    const a = nodes[seg.a];
    const b = nodes[seg.b];
    const minCx = Math.floor(Math.min(a.x, b.x) / SPATIAL_CELL);
    const maxCx = Math.floor(Math.max(a.x, b.x) / SPATIAL_CELL);
    const minCy = Math.floor(Math.min(a.y, b.y) / SPATIAL_CELL);
    const maxCy = Math.floor(Math.max(a.y, b.y) / SPATIAL_CELL);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const key = cellKey(cx, cy);
        const bucket = segmentCells.get(key);
        if (bucket) bucket.push(sIdx);
        else segmentCells.set(key, [sIdx]);
      }
    }
  }

  return { nodes, adj, segments, segmentCells, nodeCells };
}
