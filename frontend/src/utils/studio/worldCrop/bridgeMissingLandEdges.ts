import type { Point } from '../../../types/mapPack';
import { MinHeap } from './costGrid';
import type { GeodesicLandGrid } from './geodesicLandFlood';

const DIRS_4: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function areOwnersAdjacent(
  owner: Int16Array,
  width: number,
  height: number,
  a: number,
  b: number,
): boolean {
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      if (owner[idx] !== a) continue;
      if (x + 1 < width && owner[idx + 1] === b) return true;
      if (x > 0 && owner[idx - 1] === b) return true;
      if (y + 1 < height && owner[idx + width] === b) return true;
      if (y > 0 && owner[idx - width] === b) return true;
    }
  }
  return false;
}

function isRegionBoundary(
  owner: Int16Array,
  isLand: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  curOwner: number,
): boolean {
  for (const [dx, dy] of DIRS_4) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
    const nIdx = ny * width + nx;
    if (isLand[nIdx] && owner[nIdx] !== curOwner) return true;
  }
  return false;
}

function paintCorridorCell(
  owner: Int16Array,
  isLand: Uint8Array,
  protectedOwner: Int16Array,
  width: number,
  height: number,
  idx: number,
  targetOwner: number,
  otherOwner: number,
): void {
  const cx = idx % width;
  const cy = (idx - cx) / width;
  for (let dy = -2; dy <= 2; dy++) {
    const ny = cy + dy;
    if (ny < 0 || ny >= height) continue;
    const maxDx = 2 - Math.abs(dy);
    for (let dx = -maxDx; dx <= maxDx; dx++) {
      const nx = cx + dx;
      if (nx < 0 || nx >= width) continue;
      const nIdx = ny * width + nx;
      if (!isLand[nIdx]) continue;
      const prot = protectedOwner[nIdx];
      if (prot !== -1 && prot !== targetOwner && prot !== otherOwner) continue;
      if (owner[nIdx] === otherOwner) continue;
      owner[nIdx] = targetOwner;
    }
  }
}

/**
 * Longest corridor worth painting, as a multiple of the distance between the
 * two nodes. A link over a strait can have a land route right around the sea
 * (Iberia to Numidia by way of Anatolia); that link stays without a shared border.
 */
const MAX_CORRIDOR_DETOUR = 3;

/**
 * Give explicit user-drawn land-land edges on the same landmass a shared
 * border in `grid.owner`, even when another province sits between the two node
 * dots (for example, Norway wrapping north of Sweden and Finland to touch
 * St. Petersburg), as long as the land route is not a long detour.
 *
 * Uses Dijkstra strictly over land cells with a strong preference for hugging
 * coastlines and existing province boundaries.
 */
export function bridgeMissingLandEdges(
  grid: GeodesicLandGrid,
  landNodes: Point[],
  landEdgePairs: [number, number][],
): number {
  if (landEdgePairs.length === 0 || landNodes.length < 2) return 0;

  const { width, height, viewBox, isLand, owner } = grid;
  const total = width * height;
  const stepX = viewBox.width / width;
  const stepY = viewBox.height / height;

  const isCoast = new Uint8Array(total);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      if (!isLand[idx]) continue;
      if (
        x === 0 ||
        x === width - 1 ||
        y === 0 ||
        y === height - 1 ||
        !isLand[idx - 1] ||
        !isLand[idx + 1] ||
        !isLand[idx - width] ||
        !isLand[idx + width]
      ) {
        isCoast[idx] = 1;
      }
    }
  }

  const protectedOwner = new Int16Array(total).fill(-1);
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
    for (let dy = -2; dy <= 2; dy++) {
      const ny = gy + dy;
      if (ny < 0 || ny >= height) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const nx = gx + dx;
        if (nx < 0 || nx >= width) continue;
        protectedOwner[ny * width + nx] = n;
      }
    }
  }

  let bridged = 0;
  const dist = new Float64Array(total);
  const prev = new Int32Array(total);
  const visited = new Uint8Array(total);

  for (const [a, b] of landEdgePairs) {
    if (
      a === b ||
      a < 0 ||
      b < 0 ||
      a >= landNodes.length ||
      b >= landNodes.length
    ) {
      continue;
    }
    if (areOwnersAdjacent(owner, width, height, a, b)) continue;

    dist.fill(Number.POSITIVE_INFINITY);
    prev.fill(-1);
    visited.fill(0);
    const heap = new MinHeap();

    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const idx = row + x;
        if (owner[idx] !== a || !isLand[idx]) continue;
        if (isRegionBoundary(owner, isLand, width, height, x, y, a)) {
          dist[idx] = 0;
          heap.push(idx, 0);
        }
      }
    }

    let targetIdx = -1;
    while (heap.size > 0) {
      const popped = heap.pop();
      if (!popped) break;
      const [idx, d] = popped;
      if (visited[idx] || d > dist[idx]) continue;
      visited[idx] = 1;

      if (owner[idx] === b) {
        targetIdx = idx;
        break;
      }

      const x = idx % width;
      const y = (idx - x) / width;

      for (const [dx, dy] of DIRS_4) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        if (!isLand[nIdx] || visited[nIdx]) continue;
        const prot = protectedOwner[nIdx];
        if (prot !== -1 && prot !== a && prot !== b) continue;

        const nOwner = owner[nIdx];
        let stepCost = 0;
        if (nOwner !== a && nOwner !== b) {
          if (isCoast[nIdx]) {
            stepCost = 1.0;
          } else if (
            isRegionBoundary(owner, isLand, width, height, nx, ny, nOwner)
          ) {
            stepCost = 2.5;
          } else {
            stepCost = 6.0;
          }
        }
        const nd = d + stepCost;
        if (nd < dist[nIdx]) {
          dist[nIdx] = nd;
          prev[nIdx] = idx;
          heap.push(nIdx, nd);
        }
      }
    }

    if (targetIdx === -1) continue;

    // Reconstruct intermediate cells strictly between `a` and `b`.
    const inter: number[] = [];
    let cur = prev[targetIdx];
    while (cur !== -1 && owner[cur] !== a) {
      inter.push(cur);
      cur = prev[cur];
    }
    inter.reverse();

    if (inter.length === 0) continue;
    const directCells =
      Math.abs(landNodes[a].x - landNodes[b].x) / stepX +
      Math.abs(landNodes[a].y - landNodes[b].y) / stepY;
    if (inter.length > directCells * MAX_CORRIDOR_DETOUR) continue;

    const mid = Math.max(1, Math.ceil(inter.length / 2));
    for (let i = 0; i < mid; i++) {
      paintCorridorCell(
        owner,
        isLand,
        protectedOwner,
        width,
        height,
        inter[i],
        a,
        b,
      );
    }
    for (let i = mid; i < inter.length; i++) {
      paintCorridorCell(
        owner,
        isLand,
        protectedOwner,
        width,
        height,
        inter[i],
        b,
        a,
      );
    }
    // Guarantee the exact spine cells stay assigned to their half so `a` and `b`
    // are strictly 4-adjacent after dilation.
    for (let i = 0; i < mid; i++) {
      owner[inter[i]] = a;
    }
    for (let i = mid; i < inter.length; i++) {
      owner[inter[i]] = b;
    }
    bridged++;
  }

  return bridged;
}
