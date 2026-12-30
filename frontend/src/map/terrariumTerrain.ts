import type { GeoBBox, MapCropSource, MapViewBox } from '../types/mapPack';
import { normalizeProjectedCoords } from '../utils/studio/worldCrop/geoProject';

const TILE_URL =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const TILE_SIZE = 256;
const MIN_ZOOM = 4;
const MAX_ZOOM = 7;

export interface TerrariumTileRange {
  zoom: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Decode AWS/Mapzen "terrarium" PNG RGB pixel to elevation in meters. */
export function decodeTerrariumMeters(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

function lonToTileX(lon: number, zoom: number): number {
  const n = 2 ** zoom;
  return Math.floor(((lon + 180) / 360) * n);
}

function latToTileY(lat: number, zoom: number): number {
  const clamped = Math.max(-84, Math.min(84, lat));
  const rad = (clamped * Math.PI) / 180;
  const n = 2 ** zoom;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n,
  );
}

function lonToMosaicX(lon: number, zoom: number, minX: number): number {
  return ((lon + 180) / 360) * 2 ** zoom * TILE_SIZE - minX * TILE_SIZE;
}

function latToMosaicY(lat: number, zoom: number, minY: number): number {
  const clamped = Math.max(-84, Math.min(84, lat));
  const rad = (clamped * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
      2 ** zoom *
      TILE_SIZE -
    minY * TILE_SIZE
  );
}

/** Pick the highest zoom in `[4, 7]` whose tile grid covering `bbox` fits within `maxTiles`. */
export function pickTerrariumZoom(
  bbox: GeoBBox,
  maxTiles = 25,
): TerrariumTileRange {
  for (let zoom = MAX_ZOOM; zoom >= MIN_ZOOM; zoom--) {
    const n = 2 ** zoom;
    const minX = Math.max(0, Math.min(n - 1, lonToTileX(bbox.minLon, zoom)));
    const maxX = Math.max(0, Math.min(n - 1, lonToTileX(bbox.maxLon, zoom)));
    const minY = Math.max(0, Math.min(n - 1, latToTileY(bbox.maxLat, zoom)));
    const maxY = Math.max(0, Math.min(n - 1, latToTileY(bbox.minLat, zoom)));
    const count = (maxX - minX + 1) * (maxY - minY + 1);
    if (count <= maxTiles) {
      return { zoom, minX, maxX, minY, maxY };
    }
  }
  const n = 2 ** MIN_ZOOM;
  return {
    zoom: MIN_ZOOM,
    minX: Math.max(0, Math.min(n - 1, lonToTileX(bbox.minLon, MIN_ZOOM))),
    maxX: Math.max(0, Math.min(n - 1, lonToTileX(bbox.maxLon, MIN_ZOOM))),
    minY: Math.max(0, Math.min(n - 1, latToTileY(bbox.maxLat, MIN_ZOOM))),
    maxY: Math.max(0, Math.min(n - 1, latToTileY(bbox.minLat, MIN_ZOOM))),
  };
}

const tileCache = new Map<string, Promise<Float32Array | null>>();

function loadTile(
  z: number,
  x: number,
  y: number,
): Promise<Float32Array | null> {
  const key = `${z}/${x}/${y}`;
  const cached = tileCache.get(key);
  if (cached) return cached;

  const task = new Promise<Float32Array | null>((resolve) => {
    if (typeof Image === 'undefined' || typeof document === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = TILE_SIZE;
        canvas.height = TILE_SIZE;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, TILE_SIZE, TILE_SIZE);
        const data = ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
        const meters = new Float32Array(TILE_SIZE * TILE_SIZE);
        for (let i = 0; i < meters.length; i++) {
          const p = i * 4;
          meters[i] = decodeTerrariumMeters(data[p], data[p + 1], data[p + 2]);
        }
        resolve(meters);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = TILE_URL.replace('{z}', String(z))
      .replace('{x}', String(x))
      .replace('{y}', String(y));
  });

  tileCache.set(key, task);
  return task;
}

/**
 * Fetch real AWS Terrarium tiles covering `crop.bbox` and bilinear-sample elevation in meters
 * into a `w × h` grid matching `viewBox`. Returns `null` if offline or canvas/Image unavailable.
 */
export async function sampleCropElevation(
  crop: MapCropSource,
  vb: MapViewBox,
  w: number,
  h: number,
  scale: number,
): Promise<Float32Array | null> {
  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  const range = pickTerrariumZoom(crop.bbox);
  const cols = range.maxX - range.minX + 1;
  const rows = range.maxY - range.minY + 1;
  const mosaicW = cols * TILE_SIZE;
  const mosaicH = rows * TILE_SIZE;

  const jobs: { tx: number; ty: number; p: Promise<Float32Array | null> }[] =
    [];
  for (let ty = range.minY; ty <= range.maxY; ty++) {
    for (let tx = range.minX; tx <= range.maxX; tx++) {
      jobs.push({ tx, ty, p: loadTile(range.zoom, tx, ty) });
    }
  }
  const results = await Promise.all(jobs.map((j) => j.p));
  const loadedCount = results.filter(Boolean).length;
  if (loadedCount === 0) return null;

  const mosaic = new Float32Array(mosaicW * mosaicH);
  for (let i = 0; i < jobs.length; i++) {
    const tile = results[i];
    if (!tile) continue;
    const ox = (jobs[i].tx - range.minX) * TILE_SIZE;
    const oy = (jobs[i].ty - range.minY) * TILE_SIZE;
    for (let y = 0; y < TILE_SIZE; y++) {
      const dstOffset = (oy + y) * mosaicW + ox;
      mosaic.set(tile.subarray(y * TILE_SIZE, (y + 1) * TILE_SIZE), dstOffset);
    }
  }

  const { fromViewBox } = normalizeProjectedCoords(
    crop.bbox,
    'equirectangular',
    vb,
    0,
  );
  const mxForX = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const [lon] = fromViewBox({ x: vb.x + (x + 0.5) / scale, y: vb.y });
    mxForX[x] = Math.max(
      0,
      Math.min(mosaicW - 1.001, lonToMosaicX(lon, range.zoom, range.minX)),
    );
  }
  const myForY = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    const [, lat] = fromViewBox({ x: vb.x, y: vb.y + (y + 0.5) / scale });
    myForY[y] = Math.max(
      0,
      Math.min(mosaicH - 1.001, latToMosaicY(lat, range.zoom, range.minY)),
    );
  }

  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const my = myForY[y];
    const iy = Math.floor(my);
    const fy = my - iy;
    const row0 = iy * mosaicW;
    const row1 = row0 + mosaicW;
    const dstRow = y * w;
    for (let x = 0; x < w; x++) {
      const mx = mxForX[x];
      const ix = Math.floor(mx);
      const fx = mx - ix;
      const top = mosaic[row0 + ix] * (1 - fx) + mosaic[row0 + ix + 1] * fx;
      const bot = mosaic[row1 + ix] * (1 - fx) + mosaic[row1 + ix + 1] * fx;
      out[dstRow + x] = top * (1 - fy) + bot * fy;
    }
  }
  return out;
}
