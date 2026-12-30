import type { AutoSkinId } from './autoMapSkins';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function hex(s: string): Rgb {
  const n = Number.parseInt(s.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.max(0, Math.min(1, t));
  return {
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
  };
}

export function hash2(ix: number, iy: number, seed: number): number {
  let n =
    Math.imul(ix, 374761393) +
    Math.imul(iy, 668265263) +
    Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x: number, y: number, seed: number): number {
  return (
    valueNoise(x, y, seed) * 0.55 +
    valueNoise(x * 2.03, y * 2.03, seed + 17) * 0.3 +
    valueNoise(x * 4.07, y * 4.07, seed + 53) * 0.15
  );
}

/** Fast separable box blur over a float grid (2 passes approximate a Gaussian). */
export function boxBlur(
  src: Float32Array,
  w: number,
  h: number,
  radius: number,
): Float32Array {
  const r = Math.max(1, Math.round(radius));
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);
  const win = 2 * r + 1;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = src[row] * (r + 1);
    for (let x = 1; x <= r; x++) sum += src[row + Math.min(x, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / win;
      sum +=
        src[row + Math.min(x + r + 1, w - 1)] - src[row + Math.max(x - r, 0)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = tmp[x] * (r + 1);
    for (let y = 1; y <= r; y++) sum += tmp[Math.min(y, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum / win;
      sum +=
        tmp[Math.min(y + r + 1, h - 1) * w + x] -
        tmp[Math.max(y - r, 0) * w + x];
    }
  }
  return dst;
}

/** Multi-lamp NW hill-shading matching `scripts/map_table/relief.py`. */
const RELIEF_LAMPS = [
  { azimuth: 315, weight: 0.5 },
  { azimuth: 270, weight: 0.25 },
  { azimuth: 0, weight: 0.25 },
] as const;

export const LAND_ALT_RAD = (42 * Math.PI) / 180;
export const SEA_ALT_RAD = (48 * Math.PI) / 180;

export function computeHillShade(
  elev: Float32Array,
  w: number,
  h: number,
  x: number,
  y: number,
  exaggeration: number,
  altitudeRad: number,
): number {
  const left = Math.max(0, x - 1);
  const right = Math.min(w - 1, x + 1);
  const up = Math.max(0, y - 1);
  const down = Math.min(h - 1, y + 1);
  const gx =
    ((elev[y * w + right] - elev[y * w + left]) / Math.max(1, right - left)) *
    exaggeration;
  const gy =
    ((elev[down * w + x] - elev[up * w + x]) / Math.max(1, down - up)) *
    exaggeration;
  const invLen = 1 / Math.sqrt(gx * gx + gy * gy + 1);
  const sinE = Math.sin(altitudeRad);
  const cosE = Math.cos(altitudeRad);
  let sum = 0;
  for (const { azimuth, weight } of RELIEF_LAMPS) {
    const a = (azimuth * Math.PI) / 180;
    const lx = cosE * Math.sin(a);
    const ly = -cosE * Math.cos(a);
    const dot = (-gx * lx - gy * ly + sinE) * invLen;
    sum += Math.max(dot, 0) * weight;
  }
  return sum / sinE;
}

export function buildStylePalette(skinId: Exclude<AutoSkinId, 'classic'>) {
  if (skinId === 'table') {
    return {
      seaDeep: hex('#060e16'),
      seaMid: hex('#0b1a26'),
      seaShelf: hex('#2f5f70'),
      land: hex('#3f3226'),
      impassable: hex('#29221c'),
      shadow: hex('#010407'),
      river: 'rgba(14, 32, 41, 0.62)',
      lake: 'rgba(17, 41, 58, 0.85)',
      seed: 1901,
    };
  }
  if (skinId === 'table-light') {
    return {
      seaDeep: hex('#4f7288'),
      seaMid: hex('#628598'),
      seaShelf: hex('#cfdfdf'),
      land: hex('#c8b592'),
      impassable: hex('#a89878'),
      shadow: hex('#2c414f'),
      river: 'rgba(143, 171, 175, 0.72)',
      lake: 'rgba(185, 203, 200, 0.88)',
      seed: 1901,
    };
  }
  if (skinId === 'lamplit') {
    return {
      seaDeep: hex('#14100c'),
      seaMid: hex('#1b1611'),
      seaShelf: hex('#4d3923'),
      land: hex('#3a2a1c'),
      impassable: hex('#2a1f16'),
      shadow: hex('#1a110a'),
      river: 'rgba(77, 57, 35, 0.5)',
      lake: 'rgba(27, 22, 17, 0.75)',
      seed: 1902,
    };
  }
  return {
    seaDeep: hex('#082a6b'),
    seaMid: hex('#0c3b8f'),
    seaShelf: hex('#5b8be0'),
    land: hex('#eef2fb'),
    impassable: hex('#d4dcf0'),
    shadow: hex('#13234d'),
    river: 'rgba(76, 107, 148, 0.4)',
    lake: 'rgba(12, 59, 143, 0.35)',
    seed: 1903,
  };
}
