import { Delaunay } from 'd3-delaunay';
import polygonClipping from 'polygon-clipping';
import type {
  CoastTag,
  Point,
  ProvinceNodeDef,
  ProvinceStyle,
} from '../../types/mapPack';
import { parseMultiPolygonPath } from './polygonPaths';

type PcRing = [number, number][];
type PcPolygon = PcRing[];
type PcMultiPolygon = PcPolygon[];

export const COAST_OFFSETS: Record<string, [number, number]> = {
  NC: [0, -14],
  SC: [0, 14],
  EC: [14, 0],
  WC: [-14, 0],
  NE: [10, -10],
  NW: [-10, -10],
  SE: [10, 10],
  SW: [-10, 10],
};

const COMPASS_DIRS: Record<string, [number, number]> = {
  NC: [0, -1],
  SC: [0, 1],
  EC: [1, 0],
  WC: [-1, 0],
  NE: [Math.SQRT1_2, -Math.SQRT1_2],
  NW: [-Math.SQRT1_2, -Math.SQRT1_2],
  SE: [Math.SQRT1_2, Math.SQRT1_2],
  SW: [-Math.SQRT1_2, Math.SQRT1_2],
};

export function autoCoastTagId(provinceId: string, coast: string): string {
  return `coast_${provinceId}_${coast}`;
}

export function buildAutoCoastTag(
  provinceId: string,
  coast: string,
  pos: [number, number],
): CoastTag {
  const x = Math.round(pos[0]);
  const y = Math.round(pos[1]);
  return {
    id: autoCoastTagId(provinceId, coast),
    text: coast,
    svg: `<text x="${x}" y="${y}" font-size="10" font-weight="700" text-anchor="middle" dominant-baseline="central" fill="#1e293b">${coast}</text>`,
  };
}

/**
 * Keeps manual coast tags untouched while regenerating all `coast_<PID>_<CODE>` tags
 * directly from the current split-coast provinces and their anchors.
 */
export function syncAutoCoastTags(
  existingTags: CoastTag[],
  provinces: Record<string, ProvinceNodeDef>,
  provinceStyles: Record<string, ProvinceStyle>,
): CoastTag[] {
  const manual = existingTags.filter((tag) => !tag.id.startsWith('coast_'));
  const auto: CoastTag[] = [];
  for (const pid of Object.keys(provinces).sort()) {
    const prov = provinces[pid];
    if (!prov || prov.coasts.length === 0) continue;
    const pStyle = provinceStyles[pid];
    const [ux, uy] = pStyle?.unit ?? [0, 0];
    for (const coast of prov.coasts) {
      const [dx, dy] = COAST_OFFSETS[coast] ?? [14, -10];
      const pos: [number, number] = pStyle?.coasts?.[coast] ?? [
        Math.round(ux + dx),
        Math.round(uy + dy),
      ];
      auto.push(buildAutoCoastTag(pid, coast, pos));
    }
  }
  return [...manual, ...auto];
}

function raySegmentHitT(
  ox: number,
  oy: number,
  ux: number,
  uy: number,
  a: Point,
  b: Point,
): number | null {
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const denom = ux * sy - uy * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const qx = a.x - ox;
  const qy = a.y - oy;
  const t = (qx * sy - qy * sx) / denom;
  const u = (qx * uy - qy * ux) / denom;
  if (t > 0 && u >= 0 && u <= 1) return t;
  return null;
}

/**
 * Places a split-coast anchor toward its connected fleet targets (or compass direction)
 * along a ray from the province pole of inaccessibility toward the shoreline.
 */
export function computeShorelineCoastAnchor(
  primaryRing: Point[],
  center: Point,
  coast: string,
  targetPts: Point[],
): [number, number] {
  let vx = 0;
  let vy = 0;
  for (const tp of targetPts) {
    const dx = tp.x - center.x;
    const dy = tp.y - center.y;
    const d = Math.hypot(dx, dy);
    if (d > 1e-6) {
      vx += dx / d;
      vy += dy / d;
    }
  }
  if (Math.hypot(vx, vy) < 1e-3) {
    const dir = COMPASS_DIRS[coast] ?? [1, -0.5];
    vx = dir[0];
    vy = dir[1];
  }
  const len = Math.hypot(vx, vy) || 1;
  const ux = vx / len;
  const uy = vy / len;

  let maxT = 0;
  for (let i = 0; i < primaryRing.length; i++) {
    const a = primaryRing[i];
    const b = primaryRing[(i + 1) % primaryRing.length];
    const t = raySegmentHitT(center.x, center.y, ux, uy, a, b);
    if (t !== null && t > maxT) maxT = t;
  }

  if (maxT <= 0) {
    const [dx, dy] = COAST_OFFSETS[coast] ?? [14, -10];
    return [Math.round(center.x + dx), Math.round(center.y + dy)];
  }
  const dist = Math.max(12, Math.min(maxT * 0.68, Math.max(12, maxT - 8)));
  return [Math.round(center.x + ux * dist), Math.round(center.y + uy * dist)];
}

function signedArea(ring: PcRing): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return sum * 0.5;
}

function toClosedPcRing(pts: Point[]): PcRing {
  const out: PcRing = pts.map((p) => [p.x, p.y]);
  if (out.length > 0) {
    const first = out[0];
    const last = out[out.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      out.push([first[0], first[1]]);
    }
  }
  return out;
}

function serializePcRing(ring: PcRing): string {
  const fmt = (n: number) => Math.round(n * 10) / 10;
  const n =
    ring.length > 1 &&
    ring[0][0] === ring[ring.length - 1][0] &&
    ring[0][1] === ring[ring.length - 1][1]
      ? ring.length - 1
      : ring.length;
  if (n < 3) return '';
  let d = `M${fmt(ring[0][0])} ${fmt(ring[0][1])}`;
  for (let i = 1; i < n; i++) {
    d += `L${fmt(ring[i][0])} ${fmt(ring[i][1])}`;
  }
  return `${d}Z`;
}

function diamondFallbackPath(anchor: [number, number], r = 14): string {
  const [x, y] = anchor;
  return `M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`;
}

/**
 * Splits a province's SVG path into clickable per-coast sub-polygons using a
 * Voronoi partition around the coast anchors clipped to the province geometry.
 */
export function buildClippedCoastPaths(
  provincePath: string,
  coasts: string[],
  coastAnchors: Record<string, [number, number]>,
): Record<string, string> {
  if (coasts.length === 0) return {};
  const rings = parseMultiPolygonPath(provincePath);
  if (rings.length === 0) return {};
  if (coasts.length === 1) return { [coasts[0]]: provincePath };

  const anchors: [number, number][] = coasts.map(
    (c) => coastAnchors[c] ?? [0, 0],
  );
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const ring of rings) {
    for (const p of ring) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
  }
  for (const [ax, ay] of anchors) {
    minX = Math.min(minX, ax);
    maxX = Math.max(maxX, ax);
    minY = Math.min(minY, ay);
    maxY = Math.max(maxY, ay);
  }
  const pad = Math.max(20, maxX - minX, maxY - minY) * 0.25;
  const bounds: [number, number, number, number] = [
    minX - pad,
    minY - pad,
    maxX + pad,
    maxY + pad,
  ];

  // Separate outer rings from holes using signed area (positive = outer in our serializer).
  const provMulti: PcMultiPolygon = [];
  for (const ring of rings) {
    const pcRing = toClosedPcRing(ring);
    if (pcRing.length < 4) continue;
    if (signedArea(pcRing) >= 0 || provMulti.length === 0) {
      provMulti.push([pcRing]);
    } else {
      provMulti[provMulti.length - 1].push(pcRing);
    }
  }

  const voronoi = Delaunay.from(anchors).voronoi(bounds);
  const out: Record<string, string> = {};
  for (let i = 0; i < coasts.length; i++) {
    const coast = coasts[i];
    const cell = voronoi.cellPolygon(i);
    if (!cell || cell.length < 4) {
      out[coast] = diamondFallbackPath(anchors[i]);
      continue;
    }
    const cellRing: PcRing = cell.map(([x, y]) => [x, y]);
    let clipped: PcMultiPolygon = [];
    try {
      clipped = polygonClipping.intersection(provMulti, [[cellRing]]);
    } catch {
      clipped = [];
    }
    const subpaths: string[] = [];
    for (const poly of clipped) {
      for (const ring of poly) {
        const d = serializePcRing(ring);
        if (d) subpaths.push(d);
      }
    }
    out[coast] =
      subpaths.length > 0 ? subpaths.join('') : diamondFallbackPath(anchors[i]);
  }
  return out;
}
