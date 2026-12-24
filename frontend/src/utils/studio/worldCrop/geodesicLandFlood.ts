import type { MapViewBox, Point } from '../../../types/mapPack';
import {
  indexPolygons,
  isPointInIndexedPolygons,
  MinHeap,
  rasterizeCorridorBias,
  rasterizeLineCost,
} from './costGrid';
import type { ProjectedLine, ProjectedPolygon } from './types';

export interface TerrainCostLayers {
  borderLines?: ProjectedLine[];
  admin1Lines?: ProjectedLine[];
  riverLines?: ProjectedLine[];
  impassableHints?: ProjectedPolygon[];
  /** User-connected land-land edges; painted as gentle low-cost corridors on land only. */
  landCorridors?: [Point, Point][];
}

export interface TerrainCostWeights {
  borderCost?: number;
  admin1Cost?: number;
  riverCost?: number;
  barrierCost?: number;
  /** Multiplier along user-connected land-land edges (`0.2..1.0`; `>= 1` disables). */
  corridorFactor?: number;
}

export const DEFAULT_COST_WEIGHTS: Required<TerrainCostWeights> = {
  borderCost: 14,
  admin1Cost: 5,
  riverCost: 6,
  barrierCost: 8,
  corridorFactor: 0.45,
};

export const UNSEEDED_IMPASSABLE_OWNER = -2;

export interface GeodesicLandGrid {
  width: number;
  height: number;
  viewBox: MapViewBox;
  /** `1` = land, `0` = water */
  isLand: Uint8Array;
  /** Per-cell traversal friction (`>= 1.0`, or reduced on land corridors) */
  cost: Float32Array;
  /** Index into `landNodes` (`-1` for water) */
  owner: Int16Array;
  /** Eikonal arrival time */
  dist: Float64Array;
}

const DIRS_4: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const DIRS_8: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];

/**
 * Sethian's quadratic upwind Eikonal update for cell `(x, y)`:
 * solves `((u - ux)^2 + (u - uy)^2) = c^2` for isotropic wave fronts.
 */
function solveEikonal(
  x: number,
  y: number,
  width: number,
  height: number,
  isLand: Uint8Array,
  accepted: Uint8Array,
  dist: Float64Array,
  owner: Int16Array,
  cellCost: number,
): { u: number; ow: number } | null {
  let ux = Number.POSITIVE_INFINITY;
  let ox = -1;
  if (x > 0) {
    const l = y * width + (x - 1);
    if (isLand[l] && accepted[l] && dist[l] < ux) {
      ux = dist[l];
      ox = owner[l];
    }
  }
  if (x < width - 1) {
    const r = y * width + (x + 1);
    if (isLand[r] && accepted[r] && dist[r] < ux) {
      ux = dist[r];
      ox = owner[r];
    }
  }

  let uy = Number.POSITIVE_INFINITY;
  let oy = -1;
  if (y > 0) {
    const t = (y - 1) * width + x;
    if (isLand[t] && accepted[t] && dist[t] < uy) {
      uy = dist[t];
      oy = owner[t];
    }
  }
  if (y < height - 1) {
    const b = (y + 1) * width + x;
    if (isLand[b] && accepted[b] && dist[b] < uy) {
      uy = dist[b];
      oy = owner[b];
    }
  }

  const hasX = Number.isFinite(ux);
  const hasY = Number.isFinite(uy);
  if (!hasX && !hasY) return null;

  const bestOwner = ux <= uy ? ox : oy;
  if (hasX && !hasY) return { u: ux + cellCost, ow: ox };
  if (!hasX && hasY) return { u: uy + cellCost, ow: oy };

  const diff = ux - uy;
  const disc = 2 * cellCost * cellCost - diff * diff;
  if (disc >= 0) {
    return { u: 0.5 * (ux + uy + Math.sqrt(disc)), ow: bestOwner };
  }
  return { u: Math.min(ux, uy) + cellCost, ow: bestOwner };
}

/**
 * Multi-source Weighted Fast Marching (Eikonal Cost-Distance) strictly through
 * land pixels, weighted by real-world Natural Earth geography.
 */
export function computeGeodesicLandFlood(
  viewBox: MapViewBox,
  landPolygons: ProjectedPolygon[],
  landNodes: Point[],
  gridWidth = 280,
  costLayers: TerrainCostLayers = {},
  weights: TerrainCostWeights = {},
): GeodesicLandGrid {
  const aspect = viewBox.height / Math.max(1, viewBox.width);
  const maxDim = Math.max(60, gridWidth);
  const width = aspect > 1 ? Math.max(40, Math.round(maxDim / aspect)) : maxDim;
  const height =
    aspect > 1 ? maxDim : Math.max(40, Math.round(maxDim * aspect));
  const total = width * height;
  const isLand = new Uint8Array(total);
  const cost = new Float32Array(total).fill(1);
  const owner = new Int16Array(total).fill(-1);
  const dist = new Float64Array(total).fill(Number.POSITIVE_INFINITY);
  const accepted = new Uint8Array(total);

  const w = { ...DEFAULT_COST_WEIGHTS, ...weights };
  const stepX = viewBox.width / width;
  const stepY = viewBox.height / height;
  const indexedLand = indexPolygons(landPolygons);
  const indexedBarriers = indexPolygons(costLayers.impassableHints ?? []);

  for (let y = 0; y < height; y++) {
    const py = viewBox.y + (y + 0.5) * stepY;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const px = viewBox.x + (x + 0.5) * stepX;
      const pt = { x: px, y: py };
      if (isPointInIndexedPolygons(pt, indexedLand)) {
        const idx = row + x;
        isLand[idx] = 1;
        if (
          indexedBarriers.length > 0 &&
          isPointInIndexedPolygons(pt, indexedBarriers)
        ) {
          cost[idx] = Math.max(cost[idx], 1 + w.barrierCost);
        }
      }
    }
  }

  rasterizeLineCost(
    cost,
    width,
    height,
    viewBox,
    costLayers.admin1Lines ?? [],
    w.admin1Cost,
  );
  rasterizeLineCost(
    cost,
    width,
    height,
    viewBox,
    costLayers.riverLines ?? [],
    w.riverCost,
  );
  rasterizeLineCost(
    cost,
    width,
    height,
    viewBox,
    costLayers.borderLines ?? [],
    w.borderCost,
  );
  rasterizeCorridorBias(
    cost,
    isLand,
    width,
    height,
    viewBox,
    costLayers.landCorridors ?? [],
    w.corridorFactor,
  );

  const heap = new MinHeap();
  for (let n = 0; n < landNodes.length; n++) {
    const pt = landNodes[n];
    const gx = Math.max(
      0,
      Math.min(width - 1, Math.floor((pt.x - viewBox.x) / stepX)),
    );
    const gy = Math.max(
      0,
      Math.min(height - 1, Math.floor((pt.y - viewBox.y) / stepY)),
    );
    let seedIdx = gy * width + gx;

    if (!isLand[seedIdx]) {
      let best = -1;
      let bestD = 37;
      for (let dy = -6; dy <= 6; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -6; dx <= 6; dx++) {
          const nx = gx + dx;
          if (nx < 0 || nx >= width) continue;
          const idx = ny * width + nx;
          if (!isLand[idx]) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD) {
            bestD = d2;
            best = idx;
          }
        }
      }
      if (best >= 0) seedIdx = best;
    }

    if (dist[seedIdx] > 0) {
      isLand[seedIdx] = 1;
      dist[seedIdx] = 0;
      owner[seedIdx] = n;
      heap.push(seedIdx, 0);
    }
  }

  while (heap.size > 0) {
    const popped = heap.pop();
    if (!popped) break;
    const [idx, d] = popped;
    if (accepted[idx] || d > dist[idx]) continue;
    accepted[idx] = 1;

    const x = idx % width;
    const y = (idx - x) / width;

    for (const [dx, dy] of DIRS_4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const nIdx = ny * width + nx;
      if (!isLand[nIdx] || accepted[nIdx]) continue;
      const res = solveEikonal(
        nx,
        ny,
        width,
        height,
        isLand,
        accepted,
        dist,
        owner,
        cost[nIdx],
      );
      if (res && res.u < dist[nIdx]) {
        dist[nIdx] = res.u;
        owner[nIdx] = res.ow;
        heap.push(nIdx, res.u);
      }
    }
  }

  // Assign unreachable land (pinched fjords or nearshore islets) from the
  // nearest already-owned land pixel within a short water gap. Distant
  // unseeded landmasses across open water stay `UNSEEDED_IMPASSABLE_OWNER`.
  if (landNodes.length > 0) {
    const maxBridgeCells = Math.max(3, Math.round(14 / Math.max(stepX, stepY)));
    const seaDist = new Int32Array(total).fill(-1);
    const queue = new Int32Array(total);
    let qHead = 0;
    let qTail = 0;
    for (let i = 0; i < total; i++) {
      if (owner[i] >= 0) {
        seaDist[i] = 0;
        queue[qTail++] = i;
      }
    }
    while (qHead < qTail) {
      const idx = queue[qHead++];
      const curD = seaDist[idx];
      if (curD >= maxBridgeCells) continue;
      const x = idx % width;
      const y = (idx - x) / width;
      const ow = owner[idx];
      const nextD = curD + 1;
      for (const [dx, dy] of DIRS_8) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        if (seaDist[nIdx] !== -1) continue;
        seaDist[nIdx] = nextD;
        owner[nIdx] = ow;
        queue[qTail++] = nIdx;
      }
    }
    for (let i = 0; i < total; i++) {
      if (!isLand[i]) {
        owner[i] = -1;
      } else if (owner[i] === -1) {
        owner[i] = UNSEEDED_IMPASSABLE_OWNER;
      }
    }
  }

  return { width, height, viewBox, isLand, cost, owner, dist };
}
