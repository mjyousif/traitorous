import type { MapViewBox, Point } from '../../../types/mapPack';
import type {
  GeoBBox,
  GeoProjectionKind,
  LonLat,
  ProjectedLine,
  ProjectedPolygon,
} from './types';

const DEG_TO_RAD = Math.PI / 180;

export type LocalProjector = (coord: LonLat) => Point;
export type InverseLocalProjector = (pt: Point) => LonLat;

export interface NormalizedTransform {
  project: LocalProjector;
  toViewBox: (coord: LonLat) => Point;
  fromViewBox: (pt: Point) => LonLat;
}

/**
 * Create a local cosine-corrected Equirectangular projector centered on `bbox`
 * so parallels and meridians stay straight and maps fill rectangular bounds cleanly.
 */
export function createLocalProjector(
  bbox: GeoBBox,
  _kind: GeoProjectionKind = 'equirectangular',
): LocalProjector {
  const centerLon = (bbox.minLon + bbox.maxLon) * 0.5;
  const centerLat = (bbox.minLat + bbox.maxLat) * 0.5;
  const cosCenter = Math.max(0.1, Math.cos(centerLat * DEG_TO_RAD));

  return ([lon, lat]) => ({
    x: (lon - centerLon) * cosCenter,
    y: -(lat - centerLat),
  });
}

/**
 * Compute a `viewBox` matching the cropped region's true projected aspect ratio
 * (longer side = `maxDim`) so there are zero empty letterbox bars on any side.
 */
export function fitViewBoxToBBox(
  bbox: GeoBBox,
  kind: GeoProjectionKind = 'equirectangular',
  maxDim = 1200,
): MapViewBox {
  const project = createLocalProjector(bbox, kind);
  const p0 = project([bbox.minLon, bbox.minLat]);
  const p1 = project([bbox.maxLon, bbox.maxLat]);
  const rawW = Math.max(1e-6, Math.abs(p1.x - p0.x));
  const rawH = Math.max(1e-6, Math.abs(p1.y - p0.y));
  const aspect = rawW / rawH;
  if (aspect >= 1) {
    return {
      x: 0,
      y: 0,
      width: maxDim,
      height: Math.max(200, Math.round(maxDim / aspect)),
    };
  }
  return {
    x: 0,
    y: 0,
    width: Math.max(200, Math.round(maxDim * aspect)),
    height: maxDim,
  };
}

/**
 * Compute an aspect-preserving transform mapping the projected `bbox` boundary
 * into `viewBox` with optional inner padding.
 */
export function normalizeProjectedCoords(
  bbox: GeoBBox,
  kind: GeoProjectionKind,
  viewBox: MapViewBox,
  padding = 0,
): NormalizedTransform {
  const project = createLocalProjector(bbox, kind);
  const samples: LonLat[] = [];
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const lon = bbox.minLon + (bbox.maxLon - bbox.minLon) * t;
    const lat = bbox.minLat + (bbox.maxLat - bbox.minLat) * t;
    samples.push([lon, bbox.minLat], [lon, bbox.maxLat]);
    samples.push([bbox.minLon, lat], [bbox.maxLon, lat]);
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const coord of samples) {
    const p = project(coord);
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const rawW = Math.max(1e-9, maxX - minX);
  const rawH = Math.max(1e-9, maxY - minY);
  const innerW = Math.max(1, viewBox.width - padding * 2);
  const innerH = Math.max(1, viewBox.height - padding * 2);
  const scale = Math.min(innerW / rawW, innerH / rawH);
  const offsetX = viewBox.x + (viewBox.width - rawW * scale) * 0.5;
  const offsetY = viewBox.y + (viewBox.height - rawH * scale) * 0.5;

  const toViewBox: LocalProjector = (coord) => {
    const p = project(coord);
    return {
      x: Math.round(((p.x - minX) * scale + offsetX) * 100) / 100,
      y: Math.round(((p.y - minY) * scale + offsetY) * 100) / 100,
    };
  };

  const inverse = createInverseLocalProjector(bbox, kind);
  const fromViewBox: InverseLocalProjector = (pt) =>
    inverse({
      x: (pt.x - offsetX) / scale + minX,
      y: (pt.y - offsetY) / scale + minY,
    });

  return { project, toViewBox, fromViewBox };
}

/** Exact closed-form inverse of `createLocalProjector` for lossless reprojection. */
export function createInverseLocalProjector(
  bbox: GeoBBox,
  _kind: GeoProjectionKind = 'equirectangular',
): InverseLocalProjector {
  const centerLon = (bbox.minLon + bbox.maxLon) * 0.5;
  const centerLat = (bbox.minLat + bbox.maxLat) * 0.5;
  const cosCenter = Math.max(0.1, Math.cos(centerLat * DEG_TO_RAD));

  return (p) => [p.x / cosCenter + centerLon, -p.y + centerLat];
}

function perpDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq),
  );
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function rdp(points: Point[], epsilon: number): Point[] {
  if (points.length <= 2 || epsilon <= 0) return points;
  const stack: [number, number][] = [[0, points.length - 1]];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  while (stack.length > 0) {
    const pair = stack.pop();
    if (!pair) break;
    const [start, end] = pair;
    let maxDist = -1;
    let maxIdx = start;
    for (let i = start + 1; i < end; i++) {
      const d = perpDist(points[i], points[start], points[end]);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxDist > epsilon) {
      keep[maxIdx] = 1;
      if (maxIdx - start > 1) stack.push([start, maxIdx]);
      if (end - maxIdx > 1) stack.push([maxIdx, end]);
    }
  }

  const out: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) out.push(points[i]);
  }
  return out;
}

/** Ramer-Douglas-Peucker simplification for an open polyline. */
export function simplifyLine(
  line: ProjectedLine,
  epsilon: number,
): ProjectedLine {
  if (line.length <= 2 || epsilon <= 0) return line;
  return rdp(line, epsilon);
}

/** Ramer-Douglas-Peucker simplification for a closed polygon ring (>= 3 vertices kept). */
export function simplifyRing(ring: Point[], epsilon: number): Point[] {
  if (ring.length <= 3 || epsilon <= 0) return ring;
  const closed = [...ring, ring[0]];
  const simplified = rdp(closed, epsilon);
  if (simplified.length > 1) simplified.pop();
  return simplified.length >= 3 ? simplified : ring.slice(0, 3);
}

export function countPolygonVertices(polygons: ProjectedPolygon[]): number {
  let total = 0;
  for (const poly of polygons) {
    total += poly.outer.length;
    for (const hole of poly.holes) total += hole.length;
  }
  return total;
}

function simplifyPolygons(
  polygons: ProjectedPolygon[],
  epsilon: number,
): ProjectedPolygon[] {
  return polygons.map((poly) => ({
    outer: simplifyRing(poly.outer, epsilon),
    holes: poly.holes
      .map((hole) => simplifyRing(hole, epsilon))
      .filter((hole) => hole.length >= 3),
  }));
}

/**
 * Simplify polygons via binary search on RDP epsilon until total vertices fit
 * within `maxVertices` (always retaining at least 3 vertices per ring).
 */
export function enforceVertexBudget(
  polygons: ProjectedPolygon[],
  maxVertices: number,
): ProjectedPolygon[] {
  const initialCount = countPolygonVertices(polygons);
  if (maxVertices <= 0 || initialCount <= maxVertices) {
    return polygons;
  }

  let low = 0.05;
  let high = 40;
  let best = polygons;

  // Ensure upper bound is large enough to reach the target if possible.
  while (
    high < 640 &&
    countPolygonVertices(simplifyPolygons(polygons, high)) > maxVertices
  ) {
    high *= 2;
  }

  for (let iter = 0; iter < 14; iter++) {
    const mid = (low + high) * 0.5;
    const candidate = simplifyPolygons(polygons, mid);
    if (countPolygonVertices(candidate) <= maxVertices) {
      best = candidate;
      high = mid;
    } else {
      low = mid;
    }
  }

  return countPolygonVertices(best) <= maxVertices
    ? best
    : simplifyPolygons(polygons, high);
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

/** Serialize projected polygons (outer + holes) into a single SVG `d` path string. */
export function polygonsToSvgPath(polygons: ProjectedPolygon[]): string {
  const parts: string[] = [];
  for (const poly of polygons) {
    for (const ring of [poly.outer, ...poly.holes]) {
      if (ring.length < 3) continue;
      parts.push(
        `M${fmt(ring[0].x)} ${fmt(ring[0].y)}` +
          ring
            .slice(1)
            .map((p) => `L${fmt(p.x)} ${fmt(p.y)}`)
            .join('') +
          'Z',
      );
    }
  }
  return parts.join('');
}

/** Serialize projected polylines into a single SVG `d` path string. */
export function linesToSvgPath(lines: ProjectedLine[]): string {
  const parts: string[] = [];
  for (const line of lines) {
    if (line.length < 2) continue;
    parts.push(
      `M${fmt(line[0].x)} ${fmt(line[0].y)}` +
        line
          .slice(1)
          .map((p) => `L${fmt(p.x)} ${fmt(p.y)}`)
          .join(''),
    );
  }
  return parts.join('');
}

/** Build a clean, filter-free standalone SVG coastline silhouette document. */
export function buildStandaloneCoastlineSvg(
  viewBox: MapViewBox,
  landPathD: string,
): string {
  const vbAttr = `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbAttr}" width="${viewBox.width}" height="${viewBox.height}">`,
    `  <rect x="${viewBox.x}" y="${viewBox.y}" width="${viewBox.width}" height="${viewBox.height}" fill="#1f4156"/>`,
    `  <path d="${landPathD}" fill="#d9c6a3" fill-rule="evenodd" stroke="#2c241b" stroke-width="1.2" stroke-linejoin="round"/>`,
    '</svg>',
  ].join('\n');
}
