import type {
  GeometryLayer,
  MapViewBox,
  NodeLayer,
  Point,
} from '../../types/mapPack';
import type { TerrainMaskClass } from './maskedSubdivider';
import { parseMultiPolygonPath } from './polygonGenerator';

export interface TerrainMaskGrid {
  width: number;
  height: number;
  viewBox: MapViewBox;
  data: Uint8Array;
}

export function createTerrainMask(
  viewBox: MapViewBox,
  fillClass: TerrainMaskClass = 0,
  gridW = 240,
): TerrainMaskGrid {
  const w = Math.max(32, Math.round(gridW));
  const h = Math.max(
    32,
    Math.round((w * Math.max(1, viewBox.height)) / Math.max(1, viewBox.width)),
  );
  const data = new Uint8Array(w * h);
  if (fillClass !== 0) data.fill(fillClass);
  return { width: w, height: h, viewBox, data };
}

export function sampleTerrainMaskGrid(
  grid: TerrainMaskGrid,
  pt: Point,
): TerrainMaskClass {
  const { width, height, viewBox, data } = grid;
  const nx = (pt.x - viewBox.x) / Math.max(1, viewBox.width);
  const ny = (pt.y - viewBox.y) / Math.max(1, viewBox.height);
  const gx = Math.max(0, Math.min(width - 1, Math.floor(nx * width)));
  const gy = Math.max(0, Math.min(height - 1, Math.floor(ny * height)));
  return data[gy * width + gx] as TerrainMaskClass;
}

export function paintTerrainStroke(
  grid: TerrainMaskGrid,
  fromPt: Point,
  toPt: Point,
  radiusSvg: number,
  value: TerrainMaskClass,
): TerrainMaskGrid {
  const { width, height, viewBox } = grid;
  const next = new Uint8Array(grid.data);
  const rx = (Math.max(4, radiusSvg) * width) / Math.max(1, viewBox.width);
  const ry = (Math.max(4, radiusSvg) * height) / Math.max(1, viewBox.height);
  const rGrid = Math.max(1, (rx + ry) * 0.5);
  const r2 = rGrid * rGrid;

  const toGridX = (sx: number) =>
    ((sx - viewBox.x) / Math.max(1, viewBox.width)) * width;
  const toGridY = (sy: number) =>
    ((sy - viewBox.y) / Math.max(1, viewBox.height)) * height;

  const x0 = toGridX(fromPt.x);
  const y0 = toGridY(fromPt.y);
  const x1 = toGridX(toPt.x);
  const y1 = toGridY(toPt.y);
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(dist / Math.max(0.5, rGrid * 0.35)));

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = x0 + (x1 - x0) * t;
    const cy = y0 + (y1 - y0) * t;
    const minX = Math.max(0, Math.floor(cx - rGrid));
    const maxX = Math.min(width - 1, Math.ceil(cx + rGrid));
    const minY = Math.max(0, Math.floor(cy - rGrid));
    const maxY = Math.min(height - 1, Math.ceil(cy + rGrid));
    for (let gy = minY; gy <= maxY; gy++) {
      for (let gx = minX; gx <= maxX; gx++) {
        if ((gx + 0.5 - cx) ** 2 + (gy + 0.5 - cy) ** 2 <= r2) {
          next[gy * width + gx] = value;
        }
      }
    }
  }
  return { width, height, viewBox, data: next };
}

function pointInRing(pt: Point, ring: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    if (
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInRings(pt: Point, rings: Point[][]): boolean {
  let hits = 0;
  for (const r of rings) {
    if (pointInRing(pt, r)) hits++;
  }
  return hits % 2 === 1;
}

/** Pure geometric rasterizer (works without HTML Canvas in Vitest/Node and browser). */
export function rasterizeGeometryToMask(
  nodes: NodeLayer,
  geometry: GeometryLayer,
  viewBox: MapViewBox,
  gridW = 240,
): TerrainMaskGrid {
  const grid = createTerrainMask(viewBox, 0, gridW);
  const entries: {
    cls: TerrainMaskClass;
    rings: Point[][];
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  }[] = [];

  const pushRings = (cls: TerrainMaskClass, pathStr: string) => {
    const rings = parseMultiPolygonPath(pathStr);
    if (rings.length === 0) return;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const r of rings) {
      for (const p of r) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
    }
    entries.push({ cls, rings, minX, minY, maxX, maxY });
  };

  for (const [pid, geom] of Object.entries(geometry.provinces)) {
    const prov = nodes.provinces[pid];
    if (!prov || prov.type === 'SEA') continue;
    pushRings(prov.type === 'IMPASSABLE' ? 2 : 1, geom.path);
  }
  for (const shape of geometry.impassableShapes) {
    pushRings(2, shape.geometry);
  }

  for (let gy = 0; gy < grid.height; gy++) {
    const py = viewBox.y + ((gy + 0.5) / grid.height) * viewBox.height;
    for (let gx = 0; gx < grid.width; gx++) {
      const px = viewBox.x + ((gx + 0.5) / grid.width) * viewBox.width;
      const pt = { x: px, y: py };
      let cls: TerrainMaskClass = 0;
      for (const item of entries) {
        if (
          px < item.minX ||
          px > item.maxX ||
          py < item.minY ||
          py > item.maxY
        ) {
          continue;
        }
        if (pointInRings(pt, item.rings)) {
          cls = item.cls;
          if (cls === 2) break;
        }
      }
      grid.data[gy * grid.width + gx] = cls;
    }
  }
  return grid;
}

export function renderMaskPreviewDataUrl(grid: TerrainMaskGrid): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = grid.width;
    canvas.height = grid.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const img = ctx.createImageData(grid.width, grid.height);
    for (let i = 0; i < grid.data.length; i++) {
      const o = i * 4;
      const cls = grid.data[i];
      if (cls === 1) {
        img.data[o] = 120;
        img.data[o + 1] = 184;
        img.data[o + 2] = 106;
        img.data[o + 3] = 215;
      } else if (cls === 2) {
        img.data[o] = 100;
        img.data[o + 1] = 92;
        img.data[o + 2] = 82;
        img.data[o + 3] = 225;
      } else {
        img.data[o] = 77;
        img.data[o + 1] = 163;
        img.data[o + 2] = 212;
        img.data[o + 3] = 120;
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export function classifyRgbaBuffer(
  rgba: Uint8ClampedArray,
  grid: TerrainMaskGrid,
): TerrainMaskGrid {
  for (let p = 0; p < grid.data.length; p++) {
    const o = p * 4;
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    const a = rgba[o + 3];
    if (a < 40) {
      grid.data[p] = 0;
    } else if (
      (r > g + 30 && r > b + 30) ||
      (r < 110 && g < 110 && b < 110 && Math.abs(r - g) < 25)
    ) {
      grid.data[p] = 2;
    } else if (b > g + 15 && b > r + 15) {
      grid.data[p] = 0;
    } else {
      grid.data[p] = 1;
    }
  }
  return grid;
}

/**
 * Load an uploaded SVG text or PNG/JPG File into a TerrainMaskGrid in browser environments.
 */
export async function rasterizeSilhouetteToMask(
  source: File | string,
  viewBox: MapViewBox,
  gridW = 240,
): Promise<TerrainMaskGrid> {
  const grid = createTerrainMask(viewBox, 0, gridW);
  const blob =
    typeof source === 'string'
      ? new Blob([source], { type: 'image/svg+xml' })
      : source;
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to load silhouette image.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = grid.width;
    canvas.height = grid.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable for silhouette raster.');
    ctx.clearRect(0, 0, grid.width, grid.height);
    ctx.drawImage(img, 0, 0, grid.width, grid.height);
    const { data } = ctx.getImageData(0, 0, grid.width, grid.height);
    return classifyRgbaBuffer(data, grid);
  } finally {
    URL.revokeObjectURL(url);
  }
}
