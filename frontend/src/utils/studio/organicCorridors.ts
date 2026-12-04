import type { Point } from '../../types/mapPack';
import type { FineMesh } from './fineMesh';

export class MinHeap {
  private costs: number[] = [];
  private cells: number[] = [];
  private owners: number[] = [];

  get size(): number {
    return this.costs.length;
  }

  push(cost: number, cellId: number, ownerIdx: number): void {
    this.costs.push(cost);
    this.cells.push(cellId);
    this.owners.push(ownerIdx);
    let idx = this.costs.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.costs[parent] <= this.costs[idx]) break;
      this.swap(idx, parent);
      idx = parent;
    }
  }

  pop(): { cost: number; cellId: number; ownerIdx: number } {
    const out = {
      cost: this.costs[0],
      cellId: this.cells[0],
      ownerIdx: this.owners[0],
    };
    const lastCost = this.costs.pop() as number;
    const lastCell = this.cells.pop() as number;
    const lastOwner = this.owners.pop() as number;
    if (this.costs.length > 0) {
      this.costs[0] = lastCost;
      this.cells[0] = lastCell;
      this.owners[0] = lastOwner;
      this.sink(0);
    }
    return out;
  }

  private sink(idx: number): void {
    const n = this.costs.length;
    while (true) {
      const l = idx * 2 + 1;
      const r = l + 1;
      let small = idx;
      if (l < n && this.costs[l] < this.costs[small]) small = l;
      if (r < n && this.costs[r] < this.costs[small]) small = r;
      if (small === idx) break;
      this.swap(idx, small);
      idx = small;
    }
  }

  private swap(i: number, j: number): void {
    [this.costs[i], this.costs[j]] = [this.costs[j], this.costs[i]];
    [this.cells[i], this.cells[j]] = [this.cells[j], this.cells[i]];
    [this.owners[i], this.owners[j]] = [this.owners[j], this.owners[i]];
  }
}

/** Weighted A* spine router that bends wrapping corridors around intervening nodes. */
export function routeCorridorAStar(
  mesh: FineMesh,
  owner: Int16Array,
  allowedAdj: Set<number>[],
  elevation: Float32Array,
  ridge: Float32Array,
  startCell: number,
  goalCell: number,
  aIdx: number,
  bIdx: number,
  aType: string,
  bType: string,
  thirdPartyPts: Point[],
  repelRadius: number,
): number[] | null {
  const n = mesh.cells.length;
  const gScore = new Float32Array(n).fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const open = new MinHeap();
  const goalPt = mesh.cells[goalCell].center;
  const preferSea = aType === 'SEA' && bType === 'SEA';
  const preferLand = aType !== 'SEA' && bType !== 'SEA';

  gScore[startCell] = 0;
  open.push(
    Math.hypot(
      mesh.cells[startCell].center.x - goalPt.x,
      mesh.cells[startCell].center.y - goalPt.y,
    ),
    startCell,
    0,
  );

  while (open.size > 0) {
    const { cellId: cur } = open.pop();
    if (cur === goalCell) {
      const path: number[] = [];
      let p = cur;
      while (p >= 0) {
        path.push(p);
        p = parent[p];
      }
      return path.reverse();
    }
    if (closed[cur]) continue;
    closed[cur] = 1;

    const curC = mesh.cells[cur].center;
    const nbrs = mesh.cells[cur].neighbors;
    for (let i = 0; i < nbrs.length; i++) {
      const nxt = nbrs[i];
      if (closed[nxt]) continue;
      const nxtOwner = owner[nxt];
      if (
        nxt !== goalCell &&
        nxtOwner >= 0 &&
        nxtOwner !== aIdx &&
        nxtOwner !== bIdx
      ) {
        continue;
      }

      const nc = mesh.cells[nxt].center;
      const stepDist = Math.hypot(nc.x - curC.x, nc.y - curC.y);
      let penalty = 1.0 + 0.35 * ridge[nxt];
      if (preferSea && elevation[nxt] > 0.05) {
        penalty += 3.2 + elevation[nxt] * 3.5;
      } else if (preferLand && elevation[nxt] < -0.05) {
        penalty += 2.8 + -elevation[nxt] * 3.0;
      }

      if (nxt !== goalCell && nxt !== startCell) {
        for (let k = 0; k < thirdPartyPts.length; k++) {
          const tp = thirdPartyPts[k];
          const d = Math.hypot(nc.x - tp.x, nc.y - tp.y);
          if (d < repelRadius) {
            const ratio = 1 - d / repelRadius;
            penalty += ratio * ratio * 8.0;
          }
        }
        if (nxtOwner < 0) {
          const nn = mesh.cells[nxt].neighbors;
          for (let k = 0; k < nn.length; k++) {
            const no = owner[nn[k]];
            if (
              no >= 0 &&
              no !== aIdx &&
              no !== bIdx &&
              !allowedAdj[aIdx].has(no) &&
              !allowedAdj[bIdx].has(no)
            ) {
              penalty += 6.0;
            }
          }
        }
      }

      const candG = gScore[cur] + stepDist * penalty;
      if (candG < gScore[nxt]) {
        gScore[nxt] = candG;
        parent[nxt] = cur;
        const h = Math.hypot(nc.x - goalPt.x, nc.y - goalPt.y) * 0.92;
        open.push(candG + h, nxt, 0);
      }
    }
  }
  return null;
}
