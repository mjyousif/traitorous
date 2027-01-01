import type { MapViewBox, Point } from '../../types/mapPack';
import type {
  CroppedSilhouette,
  ProjectedPolygon,
} from './worldCrop/types';

export interface WaterSeed {
  /** Normalized image coordinates in [0, 1]. */
  nx: number;
  ny: number;
}

export interface TraceImageOptions {
  /** Water seed points in normalized [0, 1] image coordinates. */
  seeds: WaterSeed[];
  /** RGB Euclidean distance tolerance (5..120). */
  tolerance: number;
  /** If true, flood-fills connected water from seeds; if false, matches any pixel near seed colors. */
  connectedOnly: boolean;
  /** Swaps land and water masks. */
  invert: boolean;
  /** RDP simplification tolerance in board SVG units (0.5..4). */
  simplifyEps: number;
  /** Minimum polygon area in board SVG units to keep (drops tiny JPEG specks). */
  minArea?: number;
}

export interface RasterImageBuffer {
  width: number;
  height: number;
  /** Original aspect ratio (origWidth / origHeight). */
  aspect: number;
  data: Uint8ClampedArray;
}

export interface TraceImageResult {
  silhouette: CroppedSilhouette;
  landCount: number;
  lakeCount: number;
}

const MAX_RASTER_DIM = 640;
const BOARD_LONG_SIDE = 960;

/** Decodes an uploaded image File/Blob into a downscaled RGBA buffer for fast client-side tracing. */
export async function loadImageToRaster(file: Blob): Promise<RasterImageBuffer> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = url;
    });
    const origW = img.naturalWidth || img.width;
    const origH = img.naturalHeight || img.height;
    if (origW < 4 || origH < 4) {
      throw new Error('Image is too small to trace.');
    }
    const scale = Math.min(1, MAX_RASTER_DIM / Math.max(origW, origH));
    const width = Math.max(4, Math.round(origW * scale));
    const height = Math.max(4, Math.round(origH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    return { width, height, aspect: origW / origH, data };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function samplePixelRgb(
  buf: RasterImageBuffer,
  x: number,
  y: number,
): [number, number, number] {
  const cx = Math.max(0, Math.min(buf.width - 1, x));
  const cy = Math.max(0, Math.min(buf.height - 1, y));
  const idx = (cy * buf.width + cx) * 4;
  return [buf.data[idx], buf.data[idx + 1], buf.data[idx + 2]];
}

function buildLandMask(
  buf: RasterImageBuffer,
  opts: TraceImageOptions,
): Uint8Array {
  const { width: w, height: h, data } = buf;
  const n = w * h;
  const water = new Uint8Array(n);
  const tolSq = opts.tolerance * opts.tolerance * 3;

  const seedPts: [number, number][] =
    opts.seeds.length > 0
      ? opts.seeds.map((s) => [
          Math.max(0, Math.min(w - 1, Math.round(s.nx * (w - 1)))),
          Math.max(0, Math.min(h - 1, Math.round(s.ny * (h - 1)))),
        ])
      : [
          [1, 1],
          [w - 2, 1],
          [1, h - 2],
          [w - 2, h - 2],
        ];

  const seedColors = seedPts.map(([sx, sy]) => samplePixelRgb(buf, sx, sy));

  const matchesSeedColor = (idx4: number, r0: number, g0: number, b0: number) => {
    const dr = data[idx4] - r0;
    const dg = data[idx4 + 1] - g0;
    const db = data[idx4 + 2] - b0;
    return dr * dr + dg * dg + db * db <= tolSq;
  };

  if (opts.connectedOnly) {
    const queue = new Int32Array(n);
    for (let s = 0; s < seedPts.length; s++) {
      const [sx, sy] = seedPts[s];
      const [r0, g0, b0] = seedColors[s];
      const start = sy * w + sx;
      if (water[start]) continue;
      water[start] = 1;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      while (head < tail) {
        const cur = queue[head++];
        const x = cur % w;
        const y = (cur - x) / w;
        if (x > 0) {
          const nb = cur - 1;
          if (!water[nb] && matchesSeedColor(nb * 4, r0, g0, b0)) {
            water[nb] = 1;
            queue[tail++] = nb;
          }
        }
        if (x + 1 < w) {
          const nb = cur + 1;
          if (!water[nb] && matchesSeedColor(nb * 4, r0, g0, b0)) {
            water[nb] = 1;
            queue[tail++] = nb;
          }
        }
        if (y > 0) {
          const nb = cur - w;
          if (!water[nb] && matchesSeedColor(nb * 4, r0, g0, b0)) {
            water[nb] = 1;
            queue[tail++] = nb;
          }
        }
        if (y + 1 < h) {
          const nb = cur + w;
          if (!water[nb] && matchesSeedColor(nb * 4, r0, g0, b0)) {
            water[nb] = 1;
            queue[tail++] = nb;
          }
        }
      }
    }
  } else {
    for (let i = 0; i < n; i++) {
      const idx4 = i * 4;
      for (let s = 0; s < seedColors.length; s++) {
        const [r0, g0, b0] = seedColors[s];
        if (matchesSeedColor(idx4, r0, g0, b0)) {
          water[i] = 1;
          break;
        }
      }
    }
  }

  // Convert to land mask (optionally inverted) + 1-pass 3x3 despeckle to clean JPEG noise.
  const rawLand = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    rawLand[i] = opts.invert ? water[i] : water[i] ? 0 : 1;
  }

  const clean = new Uint8Array(rawLand);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const sum =
        rawLand[i - w - 1] +
        rawLand[i - w] +
        rawLand[i - w + 1] +
        rawLand[i - 1] +
        rawLand[i] +
        rawLand[i + 1] +
        rawLand[i + w - 1] +
        rawLand[i + w] +
        rawLand[i + w + 1];
      if (sum <= 2) clean[i] = 0;
      else if (sum >= 7) clean[i] = 1;
    }
  }
  return clean;
}

/**
 * Extracts closed, non-self-intersecting boundary loops from a binary land mask
 * by chaining directed unit grid edges (land on the right, water on the left).
 */
export function traceMaskLoops(mask: Uint8Array, w: number, h: number): Point[][] {
  const isLand = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;

  // Map start vertex key -> outgoing end vertex keys.
  const stride = w + 1;
  const outMap = new Map<number, number[]>();
  const addEdge = (x0: number, y0: number, x1: number, y1: number) => {
    const k0 = y0 * stride + x0;
    const k1 = y1 * stride + x1;
    const list = outMap.get(k0);
    if (list) list.push(k1);
    else outMap.set(k0, [k1]);
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isLand(x, y)) continue;
      if (!isLand(x, y - 1)) addEdge(x, y, x + 1, y); // top edge -> right
      if (!isLand(x + 1, y)) addEdge(x + 1, y, x + 1, y + 1); // right edge -> down
      if (!isLand(x, y + 1)) addEdge(x + 1, y + 1, x, y + 1); // bottom edge -> left
      if (!isLand(x - 1, y)) addEdge(x, y + 1, x, y); // left edge -> up
    }
  }

  const loops: Point[][] = [];
  for (const [startKey, list] of outMap) {
    while (list.length > 0) {
      const ring: Point[] = [];
      let cur = startKey;
      let next = list.pop()!;
      const pushPt = (k: number) => {
        const x = k % stride;
        const y = (k - x) / stride;
        ring.push({ x, y });
      };
      pushPt(cur);
      let guard = 0;
      const maxSteps = w * h * 4;
      while (next !== startKey && guard++ < maxSteps) {
        pushPt(next);
        cur = next;
        const nextList = outMap.get(cur);
        if (!nextList || nextList.length === 0) break;
        next = nextList.pop()!;
      }
      if (ring.length >= 4) {
        loops.push(ring);
      }
    }
  }
  return loops;
}

export function chaikinSmoothClosed(pts: Point[]): Point[] {
  const n = pts.length;
  if (n < 3) return pts;
  const out: Point[] = new Array(n * 2);
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    out[i * 2] = { x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 };
    out[i * 2 + 1] = {
      x: a.x * 0.25 + b.x * 0.75,
      y: a.y * 0.25 + b.y * 0.75,
    };
  }
  return out;
}

function rdpOpen(pts: Point[], epsSq: number): Point[] {
  if (pts.length <= 2) return pts;
  const stack: [number, number][] = [[0, pts.length - 1]];
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;

  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    const a = pts[start];
    const b = pts[end];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    let maxDistSq = -1;
    let bestIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const p = pts[i];
      let dSq: number;
      if (lenSq < 1e-9) {
        dSq = (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
      } else {
        const t = Math.max(
          0,
          Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq),
        );
        const px = a.x + t * dx;
        const py = a.y + t * dy;
        dSq = (p.x - px) ** 2 + (p.y - py) ** 2;
      }
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        bestIdx = i;
      }
    }
    if (maxDistSq > epsSq && bestIdx > start) {
      keep[bestIdx] = 1;
      stack.push([start, bestIdx], [bestIdx, end]);
    }
  }

  const out: Point[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

export function simplifyClosedRing(pts: Point[], eps: number): Point[] {
  if (pts.length <= 4) return pts;
  const closed = [...pts, pts[0]];
  const simp = rdpOpen(closed, eps * eps);
  if (simp.length > 1) simp.pop();
  return simp;
}

export function ringSignedArea(ring: Point[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
  }
  return sum * 0.5;
}

function pointInRing(pt: Point, ring: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    const intersects =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function polygonsToSvgD(polys: ProjectedPolygon[]): string {
  const fmt = (n: number) => Math.round(n * 10) / 10;
  const ringD = (ring: Point[]) => {
    if (ring.length < 3) return '';
    let d = `M${fmt(ring[0].x)} ${fmt(ring[0].y)}`;
    for (let i = 1; i < ring.length; i++) {
      d += `L${fmt(ring[i].x)} ${fmt(ring[i].y)}`;
    }
    return `${d}Z`;
  };
  return polys
    .map((p) => ringD(p.outer) + p.holes.map(ringD).join(''))
    .join('');
}

/**
 * Traces a raster map image into a pure-vector `CroppedSilhouette` so it drops
 * straight into Traitorous Studio with full theme, snapping, and split/merge support.
 */
export function traceRasterToSilhouette(
  buf: RasterImageBuffer,
  opts: TraceImageOptions,
): TraceImageResult {
  const viewBox: MapViewBox =
    buf.aspect >= 1
      ? {
          x: 0,
          y: 0,
          width: BOARD_LONG_SIDE,
          height: Math.round(BOARD_LONG_SIDE / buf.aspect),
        }
      : {
          x: 0,
          y: 0,
          width: Math.round(BOARD_LONG_SIDE * buf.aspect),
          height: BOARD_LONG_SIDE,
        };

  const scaleX = viewBox.width / buf.width;
  const scaleY = viewBox.height / buf.height;
  const minArea = opts.minArea ?? 20;

  const mask = buildLandMask(buf, opts);
  const rawLoops = traceMaskLoops(mask, buf.width, buf.height);

  const outers: { ring: Point[]; area: number }[] = [];
  const holes: { ring: Point[]; area: number }[] = [];

  for (const loop of rawLoops) {
    const scaled = loop.map((p) => ({
      x: p.x * scaleX,
      y: p.y * scaleY,
    }));
    const smoothed = chaikinSmoothClosed(scaled);
    const simp = simplifyClosedRing(smoothed, Math.max(0.4, opts.simplifyEps));
    if (simp.length < 3) continue;
    const area = ringSignedArea(simp);
    const absArea = Math.abs(area);
    if (absArea < minArea) continue;
    // With y-down screen coordinates and our edge orientation (land on right),
    // outer land rings have positive signed area; inner lake holes have negative.
    if (area > 0) {
      outers.push({ ring: simp, area: absArea });
    } else {
      holes.push({ ring: simp, area: absArea });
    }
  }

  outers.sort((a, b) => b.area - a.area);
  const landPolygons: ProjectedPolygon[] = outers.map((o) => ({
    outer: o.ring,
    holes: [],
  }));

  for (const h of holes) {
    const sample = h.ring[0];
    // Assign each hole to the smallest outer polygon that contains it.
    for (let i = landPolygons.length - 1; i >= 0; i--) {
      if (pointInRing(sample, landPolygons[i].outer)) {
        landPolygons[i].holes.push(h.ring);
        break;
      }
    }
  }

  const landPathD = polygonsToSvgD(landPolygons);
  const silhouette: CroppedSilhouette = {
    viewBox,
    bbox: { minLon: -180, minLat: -90, maxLon: 180, maxLat: 90 },
    projection: 'equirectangular',
    resolution: '10m',
    landPolygons,
    riverLines: [],
    borderLines: [],
    admin1Lines: [],
    impassableHints: [],
    landPathD,
    svgCoastline: landPathD,
    riverPathD: '',
    borderPathD: '',
    admin1PathD: '',
    impassablePathD: '',
    landMaskGeoJson: { type: 'FeatureCollection', features: [] },
    vertexCount: landPolygons.reduce(
      (acc, p) =>
        acc + p.outer.length + p.holes.reduce((ha, hr) => ha + hr.length, 0),
      0,
    ),
  };

  return {
    silhouette,
    landCount: landPolygons.length,
    lakeCount: holes.length,
  };
}
