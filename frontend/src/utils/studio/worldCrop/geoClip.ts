import type { GeoBBox, GeoJsonFeatureCollection, LonLat } from './types';

export interface ClippedLonLatPolygon {
  outer: LonLat[];
  holes: LonLat[][];
}

const EPS = 1e-9;

function sameCoord(a: LonLat, b: LonLat): boolean {
  return Math.abs(a[0] - b[0]) <= EPS && Math.abs(a[1] - b[1]) <= EPS;
}

/** Remove consecutive duplicate coordinates and trailing closing point matching start. */
function openRing(ring: LonLat[]): LonLat[] {
  const out: LonLat[] = [];
  for (const pt of ring) {
    if (out.length === 0 || !sameCoord(out[out.length - 1], pt)) {
      out.push([pt[0], pt[1]]);
    }
  }
  while (out.length > 1 && sameCoord(out[0], out[out.length - 1])) {
    out.pop();
  }
  return out;
}

function ringAreaAbs(ring: LonLat[]): number {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return Math.abs(area) * 0.5;
}

function ringIntersectsBBox(ring: LonLat[], bbox: GeoBBox): boolean {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return (
    maxX >= bbox.minLon &&
    minX <= bbox.maxLon &&
    maxY >= bbox.minLat &&
    minY <= bbox.maxLat
  );
}

type EdgeClip = {
  inside: (p: LonLat) => boolean;
  intersect: (a: LonLat, b: LonLat) => LonLat;
};

function clipRingAgainstEdge(ring: LonLat[], edge: EdgeClip): LonLat[] {
  const out: LonLat[] = [];
  if (ring.length === 0) return out;
  let prev = ring[ring.length - 1];
  let prevInside = edge.inside(prev);
  for (const curr of ring) {
    const currInside = edge.inside(curr);
    if (currInside) {
      if (!prevInside) out.push(edge.intersect(prev, curr));
      out.push(curr);
    } else if (prevInside) {
      out.push(edge.intersect(prev, curr));
    }
    prev = curr;
    prevInside = currInside;
  }
  return out;
}

function verticalIntersect(a: LonLat, b: LonLat, x: number): LonLat {
  const dx = b[0] - a[0];
  const t = Math.abs(dx) < EPS ? 0 : (x - a[0]) / dx;
  return [x, a[1] + (b[1] - a[1]) * t];
}

function horizontalIntersect(a: LonLat, b: LonLat, y: number): LonLat {
  const dy = b[1] - a[1];
  const t = Math.abs(dy) < EPS ? 0 : (y - a[1]) / dy;
  return [a[0] + (b[0] - a[0]) * t, y];
}

/**
 * Sutherland-Hodgman polygon ring clipping against an axis-aligned lon/lat bounding box.
 * Returns an open ring with at least 3 non-degenerate vertices, or `null` if outside/degenerate.
 */
export function clipRingToBBox(
  rawRing: LonLat[],
  bbox: GeoBBox,
): LonLat[] | null {
  let ring = openRing(rawRing);
  if (ring.length < 3 || !ringIntersectsBBox(ring, bbox)) return null;

  const edges: EdgeClip[] = [
    {
      inside: (p) => p[0] >= bbox.minLon - EPS,
      intersect: (a, b) => verticalIntersect(a, b, bbox.minLon),
    },
    {
      inside: (p) => p[0] <= bbox.maxLon + EPS,
      intersect: (a, b) => verticalIntersect(a, b, bbox.maxLon),
    },
    {
      inside: (p) => p[1] >= bbox.minLat - EPS,
      intersect: (a, b) => horizontalIntersect(a, b, bbox.minLat),
    },
    {
      inside: (p) => p[1] <= bbox.maxLat + EPS,
      intersect: (a, b) => horizontalIntersect(a, b, bbox.maxLat),
    },
  ];

  for (const edge of edges) {
    ring = clipRingAgainstEdge(ring, edge);
    if (ring.length < 3) return null;
  }

  const cleaned = openRing(ring);
  if (cleaned.length < 3 || ringAreaAbs(cleaned) <= EPS) return null;

  // Clamp minor floating point drift at edges.
  return cleaned.map(([lon, lat]) => [
    Math.min(bbox.maxLon, Math.max(bbox.minLon, lon)),
    Math.min(bbox.maxLat, Math.max(bbox.minLat, lat)),
  ]);
}

function clipPolygonRings(
  rings: LonLat[][],
  bbox: GeoBBox,
): ClippedLonLatPolygon | null {
  if (rings.length === 0) return null;
  const outer = clipRingToBBox(rings[0], bbox);
  if (!outer) return null;
  const holes: LonLat[][] = [];
  for (let i = 1; i < rings.length; i++) {
    const hole = clipRingToBBox(rings[i], bbox);
    if (hole) holes.push(hole);
  }
  return { outer, holes };
}

/** Clip all Polygon and MultiPolygon features in a GeoJSON FeatureCollection to `bbox`. */
export function clipGeoJsonPolygons(
  fc: GeoJsonFeatureCollection,
  bbox: GeoBBox,
): ClippedLonLatPolygon[] {
  const result: ClippedLonLatPolygon[] = [];
  for (const feature of fc.features) {
    const geom = feature.geometry;
    if (geom.type === 'Polygon') {
      const clipped = clipPolygonRings(geom.coordinates, bbox);
      if (clipped) result.push(clipped);
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        const clipped = clipPolygonRings(poly, bbox);
        if (clipped) result.push(clipped);
      }
    }
  }
  return result;
}

/**
 * Liang-Barsky segment clip against an axis-aligned lon/lat bounding box.
 * Returns clipped `[start, end]` segment, or `null` if fully outside.
 */
function clipSegmentToBBox(
  a: LonLat,
  b: LonLat,
  bbox: GeoBBox,
): [LonLat, LonLat] | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let t0 = 0;
  let t1 = 1;

  const checks: [number, number][] = [
    [-dx, a[0] - bbox.minLon],
    [dx, bbox.maxLon - a[0]],
    [-dy, a[1] - bbox.minLat],
    [dy, bbox.maxLat - a[1]],
  ];

  for (const [p, q] of checks) {
    if (Math.abs(p) < EPS) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }

  return [
    [a[0] + t0 * dx, a[1] + t0 * dy],
    [a[0] + t1 * dx, a[1] + t1 * dy],
  ];
}

/** Clip a polyline against `bbox`, splitting into separate chains when leaving and re-entering. */
export function clipLineToBBox(coords: LonLat[], bbox: GeoBBox): LonLat[][] {
  const chains: LonLat[][] = [];
  let current: LonLat[] = [];

  for (let i = 0; i < coords.length - 1; i++) {
    const seg = clipSegmentToBBox(coords[i], coords[i + 1], bbox);
    if (!seg) {
      if (current.length >= 2) chains.push(current);
      current = [];
      continue;
    }
    const [p0, p1] = seg;
    if (current.length === 0) {
      current = [p0, p1];
    } else if (sameCoord(current[current.length - 1], p0)) {
      if (!sameCoord(current[current.length - 1], p1)) current.push(p1);
    } else {
      if (current.length >= 2) chains.push(current);
      current = [p0, p1];
    }
  }
  if (current.length >= 2) chains.push(current);
  return chains;
}

/** Clip all LineString and MultiLineString features in a GeoJSON FeatureCollection to `bbox`. */
export function clipGeoJsonLines(
  fc: GeoJsonFeatureCollection,
  bbox: GeoBBox,
): LonLat[][] {
  const result: LonLat[][] = [];
  for (const feature of fc.features) {
    const geom = feature.geometry;
    if (geom.type === 'LineString') {
      result.push(...clipLineToBBox(geom.coordinates, bbox));
    } else if (geom.type === 'MultiLineString') {
      for (const line of geom.coordinates) {
        result.push(...clipLineToBBox(line, bbox));
      }
    }
  }
  return result;
}
