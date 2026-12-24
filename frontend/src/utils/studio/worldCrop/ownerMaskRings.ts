import type { Point } from '../../../types/mapPack';
import type { GeodesicLandGrid } from './geodesicLandFlood';
import { pointInRing } from './silhouetteGeometry';
import type { ProjectedPolygon } from './types';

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

function signedArea(ring: Point[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
  }
  return sum * 0.5;
}

/**
 * At a 4-way saddle corner where two outgoing boundary edges share a vertex,
 * turn sharpest right relative to the incoming direction `(inDx, inDy)` so
 * loops never cross into figure-8 self-intersections.
 * In y-down screen/grid coordinates with interior on the right of the directed
 * edge (x,y)->(x+1,y)->(x+1,y+1)->(x,y+1)->(x,y), a right turn keeps each
 * cell region strictly separated.
 */
function pickNextEdge(
  options: [number, number][],
  cx: number,
  cy: number,
  inDx: number,
  inDy: number,
): [number, number] {
  if (options.length === 1) return options.pop()!;
  // Turn preference relative to (inDx, inDy) in y-down coords:
  // right turn: (-inDy, inDx)  -> score 3
  // straight:   (inDx, inDy)   -> score 2
  // left turn:  (inDy, -inDx)  -> score 1
  // reverse:    (-inDx, -inDy) -> score 0
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < options.length; i++) {
    const ox = options[i][0] - cx;
    const oy = options[i][1] - cy;
    let score = 0;
    if (ox === -inDy && oy === inDx) score = 3;
    else if (ox === inDx && oy === inDy) score = 2;
    else if (ox === inDy && oy === -inDx) score = 1;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return options.splice(bestIdx, 1)[0];
}

/**
 * Extract closed SVG-ready polygons (outer rings + nested enclave holes) for a
 * single `ownerIdx` from the Fast Marching grid.
 *
 * - Expands 1 pixel into adjacent water cells only so intersecting against exact
 *   vector `landPolygons` never trims coastlines.
 * - Pins `viewBox` edge vertices and 3+-owner tripoints across Laplacian passes
 *   so adjacent provinces remain watertight with zero gaps.
 * - Attaches interior negative-area hole rings to their smallest enclosing
 *   outer ring so enclaves are never swallowed when passed to `polygon-clipping`.
 */
export function extractOwnerMaskPolygons(
  grid: GeodesicLandGrid,
  ownerIdx: number,
  smoothingPasses = 3,
): ProjectedPolygon[] {
  const { width, height, viewBox, owner, isLand } = grid;
  const stepX = viewBox.width / width;
  const stepY = viewBox.height / height;
  const passes = Math.max(0, Math.min(6, Math.round(smoothingPasses)));

  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (owner[idx] === ownerIdx) {
        mask[idx] = 1;
        for (const [dx, dy] of DIRS_8) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const nIdx = ny * width + nx;
          if (!isLand[nIdx]) mask[nIdx] = 1;
        }
      }
    }
  }

  const nextMap = new Map<string, [number, number][]>();
  const key = (x: number, y: number) => `${x},${y}`;
  const addEdge = (x1: number, y1: number, x2: number, y2: number) => {
    const k = key(x1, y1);
    const list = nextMap.get(k);
    if (list) list.push([x2, y2]);
    else nextMap.set(k, [[x2, y2]]);
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      if (y === 0 || !mask[(y - 1) * width + x]) {
        addEdge(x, y, x + 1, y);
      }
      if (x === width - 1 || !mask[y * width + (x + 1)]) {
        addEdge(x + 1, y, x + 1, y + 1);
      }
      if (y === height - 1 || !mask[(y + 1) * width + x]) {
        addEdge(x + 1, y + 1, x, y + 1);
      }
      if (x === 0 || !mask[y * width + (x - 1)]) {
        addEdge(x, y + 1, x, y);
      }
    }
  }

  // Pin any grid corner vertex shared by 3+ land owners or on the viewBox edge
  // so independent Laplacian smoothing never pulls tripoint corners apart.
  const isPinnedCorner = (vx: number, vy: number): boolean => {
    if (vx <= 0 || vx >= width || vy <= 0 || vy >= height) return true;
    let first = -2;
    let second = -2;
    let distinct = 0;
    for (let dy = -1; dy <= 0; dy++) {
      for (let dx = -1; dx <= 0; dx++) {
        const ow = owner[(vy + dy) * width + (vx + dx)];
        if (ow < 0) continue;
        if (distinct === 0) {
          first = ow;
          distinct = 1;
        } else if (ow !== first && distinct === 1) {
          second = ow;
          distinct = 2;
        } else if (ow !== first && ow !== second) {
          return true;
        }
      }
    }
    return false;
  };

  const outers: { ring: Point[]; absArea: number }[] = [];
  const holes: { ring: Point[]; absArea: number }[] = [];

  for (const [startKey, starts] of nextMap) {
    while (starts.length > 0) {
      const [sx, sy] = startKey.split(',').map(Number);
      const firstNext = starts.pop()!;
      const raw: [number, number][] = [[sx, sy], firstNext];
      let prevX = sx;
      let prevY = sy;
      let cx = firstNext[0];
      let cy = firstNext[1];
      let guard = 0;
      const maxSteps = width * height * 2;
      while ((cx !== sx || cy !== sy) && guard++ < maxSteps) {
        const list = nextMap.get(key(cx, cy));
        if (!list || list.length === 0) break;
        const next = pickNextEdge(list, cx, cy, cx - prevX, cy - prevY);
        raw.push(next);
        prevX = cx;
        prevY = cy;
        cx = next[0];
        cy = next[1];
      }
      if (raw.length < 4) continue;
      raw.pop();

      const pinned = raw.map(([gx, gy]) => isPinnedCorner(gx, gy));
      let pts = raw.map(([gx, gy]) => [gx, gy] as [number, number]);
      for (let pass = 0; pass < passes; pass++) {
        pts = pts.map(([gx, gy], idx) => {
          if (pinned[idx]) return [gx, gy];
          const prev = pts[(idx - 1 + pts.length) % pts.length];
          const next = pts[(idx + 1) % pts.length];
          return [
            (prev[0] + gx * 2 + next[0]) * 0.25,
            (prev[1] + gy * 2 + next[1]) * 0.25,
          ];
        });
      }
      const worldRing = pts.map(([gx, gy]) => ({
        x: viewBox.x + gx * stepX,
        y: viewBox.y + gy * stepY,
      }));
      const area = signedArea(worldRing);
      if (Math.abs(area) < 1e-4) continue;
      if (area > 0) {
        outers.push({ ring: worldRing, absArea: area });
      } else {
        holes.push({ ring: worldRing, absArea: -area });
      }
    }
  }

  const polygons: ProjectedPolygon[] = outers.map((o) => ({
    outer: o.ring,
    holes: [],
  }));

  for (const hole of holes) {
    const sample = hole.ring[0];
    let bestIdx = -1;
    let bestArea = Number.POSITIVE_INFINITY;
    for (let i = 0; i < outers.length; i++) {
      if (outers[i].absArea <= hole.absArea) continue;
      if (outers[i].absArea < bestArea && pointInRing(sample, outers[i].ring)) {
        bestArea = outers[i].absArea;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      polygons[bestIdx].holes.push(hole.ring);
    }
  }

  return polygons;
}
