import type { Point } from '../types/mapPack';
import { pointInRing } from '../utils/studio/worldCrop/silhouetteGeometry';

const TOKEN_RE = /[MLHVCZmlhvcz]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
const WOBBLE = 0.8;

export type Segment = [Point, Point];

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface PolygonShape {
  id: string;
  rings: Point[][];
  bbox: BBox;
}

/** Deterministic smooth displacement matching `scripts/map_art.py`. */
export function displace(x: number, y: number): Point {
  const dx =
    0.6 * Math.sin(x / 7.3 + y / 11.9 + 0.7) +
    0.4 * Math.sin(x / 19.1 - y / 23.7 + 2.1);
  const dy =
    0.6 * Math.sin(y / 8.1 - x / 13.3 + 1.3) +
    0.4 * Math.sin(y / 17.9 + x / 21.1 + 0.4);
  return { x: x + WOBBLE * dx, y: y + WOBBLE * dy };
}

/** Parse SVG path `M`, `L`, `H`, `V`, `C` (sampled), and `Z` into closed rings. */
export function parsePathRings(d: string): Point[][] {
  const toks = d.match(TOKEN_RE);
  if (!toks) return [];
  const rings: Point[][] = [];
  let cur: Point[] = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let cmd = '';
  let i = 0;

  const num = (): number => Number(toks[i++]);
  const flush = () => {
    if (cur.length >= 2) rings.push(cur);
    cur = [];
  };

  while (i < toks.length) {
    if (/^[A-Za-z]$/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    const c = cmd.toUpperCase();
    if (c === 'M') {
      flush();
      x = ox + num();
      y = oy + num();
      sx = x;
      sy = y;
      cur.push({ x, y });
      cmd = rel ? 'l' : 'L';
    } else if (c === 'L') {
      x = ox + num();
      y = oy + num();
      cur.push({ x, y });
    } else if (c === 'H') {
      x = ox + num();
      cur.push({ x, y });
    } else if (c === 'V') {
      y = oy + num();
      cur.push({ x, y });
    } else if (c === 'C') {
      const [x0, y0] = [x, y];
      const [x1, y1, x2, y2, x3, y3] = [
        ox + num(),
        oy + num(),
        ox + num(),
        oy + num(),
        ox + num(),
        oy + num(),
      ];
      for (let k = 1; k <= 4; k++) {
        const t = k / 4;
        const u = 1 - t;
        cur.push({
          x:
            u * u * u * x0 +
            3 * u * u * t * x1 +
            3 * u * t * t * x2 +
            t * t * t * x3,
          y:
            u * u * u * y0 +
            3 * u * u * t * y1 +
            3 * u * t * t * y2 +
            t * t * t * y3,
        });
      }
      x = x3;
      y = y3;
    } else if (c === 'Z') {
      if (cur.length >= 2) cur.push({ x: sx, y: sy });
      x = sx;
      y = sy;
      flush();
    } else {
      break;
    }
  }
  flush();
  return rings;
}

/** Parse polygon `points` attribute into a closed ring. */
export function parsePolygonPoints(points: string): Point[] {
  const nums = points
    .trim()
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n));
  const ring: Point[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    ring.push({ x: nums[i], y: nums[i + 1] });
  }
  if (ring.length >= 3) ring.push({ ...ring[0] });
  return ring;
}

export function ringsBBox(rings: Point[][]): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const ring of rings) {
    for (const p of ring) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  return { minX, minY, maxX, maxY };
}

/** Even-odd test across all rings of a province (handles outer rings + holes). */
export function pointInShape(pt: Point, shape: PolygonShape): boolean {
  const bb = shape.bbox;
  if (pt.x < bb.minX || pt.x > bb.maxX || pt.y < bb.minY || pt.y > bb.maxY) {
    return false;
  }
  let inside = false;
  for (const ring of shape.rings) {
    if (pointInRing(pt, ring)) inside = !inside;
  }
  return inside;
}

export function subdivideSegment(a: Point, b: Point, step: number): Segment[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len <= step) return [[a, b]];
  const count = Math.ceil(len / step);
  const segs: Segment[] = [];
  let prev = a;
  for (let i = 1; i <= count; i++) {
    const t = i / count;
    const next: Point =
      i === count ? b : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    segs.push([prev, next]);
    prev = next;
  }
  return segs;
}
