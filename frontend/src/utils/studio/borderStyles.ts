import type { MapViewBox, NodeLayer, Point } from '../../types/mapPack';
import type { BorderGenOptions } from './studioTypes';

type EdgeTerrainKind = 'frame' | 'sea' | 'coast' | 'impassable' | 'inland';

function hash2i(ix: number, iy: number, seed: number): number {
  let h =
    (Math.imul(ix, 374761393) +
      Math.imul(iy, 668265263) +
      Math.imul(seed, 1274126177)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5;
}

function hashEdgeStr(key: string, seed: number): number {
  let h = seed | 0;
  for (let i = 0; i < key.length; i++) {
    h = (Math.imul(h ^ key.charCodeAt(i), 16777619) + 0x9e3779b9) | 0;
  }
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296 - 0.5;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/** 2D deterministic multi-octave fBm noise in [-1, 1]. */
function fbm2d(x: number, y: number, seed: number, octaves = 3): number {
  let total = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const fx = x * freq;
    const fy = y * freq;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = smoothstep(fx - ix);
    const ty = smoothstep(fy - iy);
    const s = seed + o * 1013;
    const v00 = hash2i(ix, iy, s);
    const v10 = hash2i(ix + 1, iy, s);
    const v01 = hash2i(ix, iy + 1, s);
    const v11 = hash2i(ix + 1, iy + 1, s);
    const nx0 = v00 + (v10 - v00) * tx;
    const nx1 = v01 + (v11 - v01) * tx;
    total += (nx0 + (nx1 - nx0) * ty) * 2 * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return norm > 0 ? total / norm : 0;
}

function lerpPt(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function ptKey(p: Point): string {
  return `${Math.round(p.x * 2)},${Math.round(p.y * 2)}`;
}

function isOnBoxFrame(a: Point, b: Point, viewBox: MapViewBox): boolean {
  const minX = viewBox.x;
  const maxX = viewBox.x + viewBox.width;
  const minY = viewBox.y;
  const maxY = viewBox.y + viewBox.height;
  return (
    (Math.abs(a.x - minX) < 1.5 && Math.abs(b.x - minX) < 1.5) ||
    (Math.abs(a.x - maxX) < 1.5 && Math.abs(b.x - maxX) < 1.5) ||
    (Math.abs(a.y - minY) < 1.5 && Math.abs(b.y - minY) < 1.5) ||
    (Math.abs(a.y - maxY) < 1.5 && Math.abs(b.y - maxY) < 1.5)
  );
}

/** Smooth interior chain points with endpoint-preserving Chaikin subdivision. */
export function chaikinChain(pts: Point[], passes: number): Point[] {
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    if (cur.length < 3) break;
    const next: Point[] = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i];
      const b = cur[i + 1];
      if (i > 0) {
        next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      }
      if (i < cur.length - 2) {
        next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
      }
    }
    next.push(cur[cur.length - 1]);
    cur = next;
  }
  return cur.map((pt) => ({
    x: Number(pt.x.toFixed(1)),
    y: Number(pt.y.toFixed(1)),
  }));
}

function classifyEdge(
  idA: string,
  idB: string | undefined,
  a: Point,
  b: Point,
  nodes: NodeLayer,
  viewBox: MapViewBox,
): EdgeTerrainKind {
  if (!idB || isOnBoxFrame(a, b, viewBox)) return 'frame';
  const ta = nodes.provinces[idA]?.type;
  const tb = nodes.provinces[idB]?.type;
  if (ta === 'SEA' && tb === 'SEA') return 'sea';
  if (ta === 'SEA' || tb === 'SEA') return 'coast';
  if (ta === 'IMPASSABLE' || tb === 'IMPASSABLE') return 'impassable';
  return 'inland';
}

/**
 * Red Blob Games style diamond-bounded fractal edge subdivision.
 * Because `quad(u, top, v, bot)` sits inside the convex union of adjacent Voronoi cells,
 * subdivided borders never cross other edges or overlap neighboring provinces.
 */
function buildNoisyQuadEdge(
  u: Point,
  v: Point,
  siteA: Point,
  siteB: Point,
  kind: EdgeTerrainKind,
  options: BorderGenOptions,
  seed: number,
): Point[] {
  const len = Math.hypot(v.x - u.x, v.y - u.y);
  if (len < 10 || kind === 'frame') return [u, v];

  const straightSea = options.straightSeaLanes ?? true;
  if (kind === 'sea' && straightSea) return [u, v];

  const coastR = options.coastRoughness ?? 0.55;
  const inlandR = options.inlandMeander ?? 0.32;
  const ampScale =
    kind === 'coast'
      ? Math.max(0.18, coastR * 0.65)
      : kind === 'impassable'
        ? Math.max(0.22, Math.max(coastR, inlandR) * 0.55)
        : kind === 'sea'
          ? 0.14
          : Math.max(0.12, inlandR * 0.58);

  const mid = lerpPt(u, v, 0.5);
  const isDual = options.style === 'dual';
  const depthFactor =
    kind === 'coast' ? (isDual ? 0.38 : 0.46) : isDual ? 0.3 : 0.38;
  const top = lerpPt(mid, siteA, depthFactor);
  const bot = lerpPt(mid, siteB, depthFactor);

  const octaves =
    kind === 'coast'
      ? Math.max(3, (options.smoothing || 2) + 1)
      : Math.max(2, options.smoothing || 2);
  const out: Point[] = [u];

  const subdivide = (
    p: Point,
    pTop: Point,
    q: Point,
    pBot: Point,
    depth: number,
    salt: string,
  ) => {
    const segLen = Math.hypot(q.x - p.x, q.y - p.y);
    if (depth <= 0 || segLen < 8) {
      out.push(q);
      return;
    }
    const nLat = hashEdgeStr(`${salt}_l`, seed);
    const nNormal = hashEdgeStr(`${salt}_n`, seed);
    const s = 0.5 + nLat * 0.22;
    const base = lerpPt(p, q, s);
    const swing = Math.max(-0.46, Math.min(0.46, nNormal * ampScale * 1.45));
    const midPt =
      swing >= 0
        ? lerpPt(base, pTop, swing * 1.8)
        : lerpPt(base, pBot, -swing * 1.8);

    const midTop = lerpPt(pTop, midPt, 0.5);
    const midBot = lerpPt(pBot, midPt, 0.5);
    subdivide(
      p,
      lerpPt(p, pTop, 0.65),
      midPt,
      lerpPt(p, pBot, 0.65),
      depth - 1,
      `${salt}L`,
    );
    subdivide(midPt, midTop, q, midBot, depth - 1, `${salt}R`);
  };

  subdivide(u, top, v, bot, Math.min(4, octaves), `${ptKey(u)}>${ptKey(v)}`);
  const smoothPasses =
    kind === 'impassable' ? 0 : (options.curveSmoothing ?? 1);
  return smoothPasses > 0 ? chaikinChain(out, smoothPasses) : out;
}

/**
 * Displace shared edges of clipped Voronoi cells symmetrically using terrain-aware
 * fractal subdivision (zero overlaps, zero gaps, pinned junction corners).
 */
export function applyFractalSharedBorders(
  cells: Map<string, Point[]>,
  nodes: NodeLayer,
  nodePositions: Record<string, Point>,
  viewBox: MapViewBox,
  options: BorderGenOptions,
): Map<string, Point[]> {
  const edgeOwners = new Map<string, { u: Point; v: Point; ids: string[] }>();
  for (const [pid, poly] of cells.entries()) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const ka = ptKey(a);
      const kb = ptKey(b);
      if (ka === kb) continue;
      const forward = ka < kb;
      const eKey = forward ? `${ka}|${kb}` : `${kb}|${ka}`;
      const entry = edgeOwners.get(eKey);
      if (entry) {
        if (!entry.ids.includes(pid)) entry.ids.push(pid);
      } else {
        edgeOwners.set(eKey, {
          u: forward ? a : b,
          v: forward ? b : a,
          ids: [pid],
        });
      }
    }
  }

  const edgePolyline = new Map<string, Point[]>();
  for (const [eKey, { u, v, ids }] of edgeOwners.entries()) {
    const idA = ids[0];
    const idB = ids[1];
    const kind = classifyEdge(idA, idB, u, v, nodes, viewBox);
    const siteA = nodePositions[idA] ?? u;
    const siteB = idB ? (nodePositions[idB] ?? v) : v;
    const poly =
      options.style === 'classic'
        ? [u, v]
        : buildNoisyQuadEdge(u, v, siteA, siteB, kind, options, options.seed);
    edgePolyline.set(eKey, poly);
  }

  const result = new Map<string, Point[]>();
  for (const [pid, cell] of cells.entries()) {
    const pts: Point[] = [];
    for (let i = 0; i < cell.length; i++) {
      const a = cell[i];
      const b = cell[(i + 1) % cell.length];
      const ka = ptKey(a);
      const kb = ptKey(b);
      if (ka === kb) continue;
      const forward = ka < kb;
      const eKey = forward ? `${ka}|${kb}` : `${kb}|${ka}`;
      const chain = edgePolyline.get(eKey) ?? [a, b];
      const oriented = forward ? chain : [...chain].reverse();
      for (let k = 0; k < oriented.length - 1; k++) {
        pts.push(oriented[k]);
      }
    }
    result.set(pid, pts.length >= 3 ? pts : cell);
  }
  return result;
}

/**
 * Fantasy Atlas style: applies macro fBm domain-warped organic waves on top of
 * Voronoi cells using a shared multi-octave wave + diamond-clamped displacement so
 * sweeping bays, coves, and headlands remain 100% gap-free and junction-pinned.
 */
export function applyFantasyAtlasBorders(
  cells: Map<string, Point[]>,
  nodes: NodeLayer,
  nodePositions: Record<string, Point>,
  viewBox: MapViewBox,
  options: BorderGenOptions,
): Map<string, Point[]> {
  const isDual = options.style === 'dual';
  const fractalOpts: BorderGenOptions = {
    ...options,
    style: isDual ? 'dual' : 'fractal',
    smoothing: isDual
      ? Math.max(2, options.smoothing || 2)
      : Math.max(3, options.smoothing || 2),
    coastRoughness: isDual
      ? (options.coastRoughness ?? 0.6)
      : Math.max(options.coastRoughness ?? 0.55, 0.72),
    inlandMeander: isDual
      ? (options.inlandMeander ?? 0.35)
      : Math.max(options.inlandMeander ?? 0.32, 0.48),
    curveSmoothing: isDual
      ? Math.max(1, options.curveSmoothing ?? 1)
      : Math.max(options.curveSmoothing ?? 1, 2),
  };
  const fractalCells = applyFractalSharedBorders(
    cells,
    nodes,
    nodePositions,
    viewBox,
    fractalOpts,
  );

  // Subtle global fBm wave warp on shared non-junction interior vertices, tapered cleanly near corners
  const cornerKeys = new Set<string>();
  const corners: Point[] = [];
  for (const cell of cells.values()) {
    for (const p of cell) {
      const k = ptKey(p);
      if (!cornerKeys.has(k)) {
        cornerKeys.add(k);
        corners.push(p);
      }
    }
  }
  const warpScale =
    Math.max(viewBox.width, viewBox.height) * (isDual ? 0.018 : 0.025);
  const minX = viewBox.x;
  const maxX = viewBox.x + viewBox.width;
  const minY = viewBox.y;
  const maxY = viewBox.y + viewBox.height;

  const warped = new Map<string, Point[]>();
  const warpedCache = new Map<string, Point>();
  for (const [pid, poly] of fractalCells.entries()) {
    const out: Point[] = poly.map((pt) => {
      const k = ptKey(pt);
      if (cornerKeys.has(k)) return pt;
      const onFrame =
        Math.abs(pt.x - minX) < 1.5 ||
        Math.abs(pt.x - maxX) < 1.5 ||
        Math.abs(pt.y - minY) < 1.5 ||
        Math.abs(pt.y - maxY) < 1.5;
      if (onFrame) return pt;
      const cached = warpedCache.get(k);
      if (cached) return cached;
      let nearestCornerDist = Number.POSITIVE_INFINITY;
      for (const c of corners) {
        const d = Math.hypot(pt.x - c.x, pt.y - c.y);
        if (d < nearestCornerDist) nearestCornerDist = d;
      }
      const taper = Math.min(1, nearestCornerDist / 32);
      const nx = (pt.x / Math.max(1, viewBox.width)) * 4.5;
      const ny = (pt.y / Math.max(1, viewBox.height)) * 4.5;
      const wx = fbm2d(nx, ny, options.seed + 17, 3) * warpScale * 0.45 * taper;
      const wy =
        fbm2d(nx + 31.7, ny + 19.3, options.seed + 53, 3) *
        warpScale *
        0.45 *
        taper;
      const wp = {
        x: Number(Math.max(minX + 1, Math.min(maxX - 1, pt.x + wx)).toFixed(1)),
        y: Number(Math.max(minY + 1, Math.min(maxY - 1, pt.y + wy)).toFixed(1)),
      };
      warpedCache.set(k, wp);
      return wp;
    });
    warped.set(pid, out);
  }
  return warped;
}
