import type { MapViewBox, Point } from '../../types/mapPack';
import {
  chaikinSmoothClosed,
  type RasterImageBuffer,
  ringSignedArea,
  simplifyClosedRing,
  traceMaskLoops,
} from './traceImageCoastline';

/**
 * Samples the province's representative parchment/fill RGB around (sx, sy)
 * by averaging the brightest 60% of pixels in a 5x5 patch — ignoring any
 * dark ink letter or city dot the user may have clicked directly on.
 */
function sampleProvinceColor(
  buf: RasterImageBuffer,
  sx: number,
  sy: number,
): { r: number; g: number; b: number; lum: number } {
  const samples: { r: number; g: number; b: number; lum: number }[] = [];
  for (let dy = -2; dy <= 2; dy++) {
    const y = Math.max(0, Math.min(buf.height - 1, sy + dy));
    for (let dx = -2; dx <= 2; dx++) {
      const x = Math.max(0, Math.min(buf.width - 1, sx + dx));
      const i = (y * buf.width + x) * 4;
      const r = buf.data[i];
      const g = buf.data[i + 1];
      const b = buf.data[i + 2];
      samples.push({ r, g, b, lum: 0.299 * r + 0.587 * g + 0.114 * b });
    }
  }
  samples.sort((a, b) => b.lum - a.lum);
  const keep = Math.max(1, Math.ceil(samples.length * 0.6));
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let sl = 0;
  for (let i = 0; i < keep; i++) {
    sr += samples[i].r;
    sg += samples[i].g;
    sb += samples[i].b;
    sl += samples[i].lum;
  }
  return { r: sr / keep, g: sg / keep, b: sb / keep, lum: sl / keep };
}

/**
 * 1-click Magic Wand province region extractor:
 * - Flood-fills outward from `clickPt` inside the uploaded reference raster,
 *   stopping at color shifts or dark drawn border lines.
 * - Absorbs all interior holes (text labels, city dots, mountain icons) via
 *   outside-in flood fill so the province has a clean solid interior.
 * - Dilates by 1px so adjacent wand clicks meet flush along dark border lines.
 * - Returns a smoothed, simplified `Point[]` ring in `viewBox` SVG coordinates.
 */
export function traceMagicWandRing(
  buf: RasterImageBuffer,
  viewBox: MapViewBox,
  clickPt: Point,
  tolerance = 36,
): Point[] | null {
  const { width: w, height: h, data } = buf;
  const nx = (clickPt.x - viewBox.x) / viewBox.width;
  const ny = (clickPt.y - viewBox.y) / viewBox.height;
  if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;

  const sx = Math.max(0, Math.min(w - 1, Math.round(nx * (w - 1))));
  const sy = Math.max(0, Math.min(h - 1, Math.round(ny * (h - 1))));
  const seed = sampleProvinceColor(buf, sx, sy);

  const n = w * h;
  const filled = new Uint8Array(n);
  const queue = new Int32Array(n);
  const tolSq = tolerance * tolerance * 3;
  const darkCutoff = Math.max(16, seed.lum - 36);

  const matches = (idx4: number) => {
    const r = data[idx4];
    const g = data[idx4 + 1];
    const b = data[idx4 + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (lum < darkCutoff) return false;
    const dr = r - seed.r;
    const dg = g - seed.g;
    const db = b - seed.b;
    return dr * dr + dg * dg + db * db <= tolSq;
  };

  // Start BFS from the clicked pixel (or nearest matching pixel in 5x5 if clicked on dark text).
  let start = sy * w + sx;
  if (!matches(start * 4)) {
    let found = -1;
    for (let dy = -2; dy <= 2 && found < 0; dy++) {
      for (let dx = -2; dx <= 2 && found < 0; dx++) {
        const x = Math.max(0, Math.min(w - 1, sx + dx));
        const y = Math.max(0, Math.min(h - 1, sy + dy));
        const idx = y * w + x;
        if (matches(idx * 4)) found = idx;
      }
    }
    if (found < 0) return null;
    start = found;
  }

  filled[start] = 1;
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++];
    const x = cur % w;
    const y = (cur - x) / w;
    if (x > 0 && !filled[cur - 1] && matches((cur - 1) * 4)) {
      filled[cur - 1] = 1;
      queue[tail++] = cur - 1;
    }
    if (x + 1 < w && !filled[cur + 1] && matches((cur + 1) * 4)) {
      filled[cur + 1] = 1;
      queue[tail++] = cur + 1;
    }
    if (y > 0 && !filled[cur - w] && matches((cur - w) * 4)) {
      filled[cur - w] = 1;
      queue[tail++] = cur - w;
    }
    if (y + 1 < h && !filled[cur + w] && matches((cur + w) * 4)) {
      filled[cur + w] = 1;
      queue[tail++] = cur + w;
    }
  }

  if (tail < 12) return null;

  // Outside-in flood-fill on `!filled` to absorb interior text labels, dots, and mountain icons.
  const outside = new Uint8Array(n);
  head = 0;
  tail = 0;
  const seedOutside = (idx: number) => {
    if (!filled[idx] && !outside[idx]) {
      outside[idx] = 1;
      queue[tail++] = idx;
    }
  };
  for (let x = 0; x < w; x++) {
    seedOutside(x);
    seedOutside((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seedOutside(y * w);
    seedOutside(y * w + (w - 1));
  }
  while (head < tail) {
    const cur = queue[head++];
    const x = cur % w;
    const y = (cur - x) / w;
    if (x > 0) seedOutside(cur - 1);
    if (x + 1 < w) seedOutside(cur + 1);
    if (y > 0) seedOutside(cur - w);
    if (y + 1 < h) seedOutside(cur + w);
  }

  const solid = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    solid[i] = outside[i] ? 0 : 1;
  }

  // Dilate by 4px so the region crosses dark drawn border lines and coastal outlines:
  // `applyDrawnProvinceToDraft(..., overlapMode: 'flush')` then clips it cleanly
  // to the exact coastline and flush against already-drawn neighbors (one clean line, zero gaps).
  let curMask = solid;
  for (let pass = 0; pass < 4; pass++) {
    const nextMask = new Uint8Array(curMask);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (curMask[i]) continue;
        if (
          curMask[i - 1] ||
          curMask[i + 1] ||
          curMask[i - w] ||
          curMask[i + w]
        ) {
          nextMask[i] = 1;
        }
      }
    }
    curMask = nextMask;
  }

  const loops = traceMaskLoops(curMask, w, h);
  if (loops.length === 0) return null;

  const scaleX = viewBox.width / w;
  const scaleY = viewBox.height / h;
  let bestRing: Point[] | null = null;
  let bestArea = 0;
  for (const loop of loops) {
    const scaled = loop.map((p) => ({
      x: viewBox.x + p.x * scaleX,
      y: viewBox.y + p.y * scaleY,
    }));
    const simp = simplifyClosedRing(chaikinSmoothClosed(scaled), 1.4);
    if (simp.length < 3) continue;
    const area = ringSignedArea(simp);
    if (area > bestArea) {
      bestArea = area;
      bestRing = simp;
    }
  }

  return bestArea >= 25 ? bestRing : null;
}
