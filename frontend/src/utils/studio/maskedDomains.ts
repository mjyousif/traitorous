import type { NodeLayer, Point } from '../../types/mapPack';
import type { FineMesh } from './fineMesh';
import { canClaimRespectingAll } from './maskedRepair';
import { extractProvincePolygons } from './organicBoundaryMerge';
import { MinHeap, routeCorridorAStar } from './organicCorridors';
import type { BorderGenOptions } from './studioTypes';

export function targetDomainFor(type: string): 0 | 1 | 2 | 3 {
  if (type === 'SEA') return 0;
  if (type === 'IMPASSABLE') return 2;
  return 1;
}

export function floodDomain(
  mesh: FineMesh,
  owner: Int16Array,
  bestCost: Float32Array,
  mask: Uint8Array,
  seedCells: Int32Array,
  corridorCells: { cid: number; pIdx: number }[],
  pidList: string[],
  nodeTypes: string[],
  weight: Record<string, number>,
  ridge: Float32Array,
  allowedAdj: Set<number>[] | null,
  coastalNearestLand: Int16Array | null,
  domainFilter: number | null,
  meander: number,
): void {
  const heap = new MinHeap();
  for (let i = 0; i < pidList.length; i++) {
    const dom = targetDomainFor(nodeTypes[i]);
    if (domainFilter !== null && dom !== domainFilter) continue;
    if (seedCells[i] >= 0) heap.push(0, seedCells[i], i);
  }
  for (const cc of corridorCells) {
    const dom = targetDomainFor(nodeTypes[cc.pIdx]);
    if (domainFilter !== null && dom !== domainFilter) continue;
    const sPt = mesh.cells[seedCells[cc.pIdx]].center;
    const cPt = mesh.cells[cc.cid].center;
    const w = weight[pidList[cc.pIdx]] ?? 1;
    const d = (Math.hypot(cPt.x - sPt.x, cPt.y - sPt.y) * 0.22) / w;
    bestCost[cc.cid] = d;
    heap.push(d, cc.cid, cc.pIdx);
  }

  while (heap.size > 0) {
    const { cost: curCost, cellId: u, ownerIdx: pIdx } = heap.pop();
    if (curCost > bestCost[u] + 1e-6) continue;
    const dom = targetDomainFor(nodeTypes[pIdx]);
    const w = weight[pidList[pIdx]] ?? 1;
    const uc = mesh.cells[u].center;
    for (const v of mesh.cells[u].neighbors) {
      if (owner[v] >= 0 || mask[v] !== dom) continue;
      if (
        !canClaimRespectingAll(
          mesh,
          owner,
          mask,
          allowedAdj,
          nodeTypes,
          pIdx,
          v,
        )
      ) {
        continue;
      }
      const vc = mesh.cells[v].center;
      const dist = Math.hypot(vc.x - uc.x, vc.y - uc.y);
      let coastFactor = 1.0;
      if (
        dom === 0 &&
        allowedAdj &&
        coastalNearestLand &&
        coastalNearestLand[v] >= 0
      ) {
        coastFactor = allowedAdj[pIdx].has(coastalNearestLand[v]) ? 0.45 : 5.5;
      }
      const nextCost =
        curCost + (dist / w) * coastFactor * (1 + meander * 1.45 * ridge[v]);
      if (nextCost < bestCost[v]) {
        bestCost[v] = nextCost;
        owner[v] = pIdx;
        heap.push(nextCost, v, pIdx);
      }
    }
  }
}

export function fillTrappedPockets(
  mesh: FineMesh,
  owner: Int16Array,
  mask: Uint8Array,
  allowedAdj: Set<number>[] | null,
  nodeTypes: string[],
  coastalNearestLand: Int16Array | null,
  domains: number[],
): void {
  const queue: number[] = [];
  const domSet = new Set(domains);
  for (let i = 0; i < mesh.cells.length; i++) {
    if (owner[i] < 0 && domSet.has(mask[i])) queue.push(i);
  }
  const runPasses = (strictZeroPhantom: boolean, maxPasses: number) => {
    for (let pass = 0; pass < maxPasses && queue.length > 0; pass++) {
      let progressed = false;
      for (let k = queue.length - 1; k >= 0; k--) {
        const cid = queue[k];
        const dom = mask[cid];
        const counts = new Map<number, number>();
        for (const m of mesh.cells[cid].neighbors) {
          if (owner[m] >= 0 && mask[m] === dom) {
            counts.set(owner[m], (counts.get(owner[m]) ?? 0) + 1);
          }
        }
        if (counts.size === 0) continue;
        let bestOwner = -1;
        let bestScore = Number.POSITIVE_INFINITY;
        for (const [cand, cnt] of counts.entries()) {
          let samePhantoms = 0;
          let crossPhantoms = 0;
          if (allowedAdj) {
            for (const m of mesh.cells[cid].neighbors) {
              const mo = owner[m];
              if (mo < 0 || mo === cand) continue;
              if (mask[m] !== dom) {
                if (
                  !allowedAdj[cand].has(mo) ||
                  (dom === 1 && nodeTypes[cand] === 'LAND')
                ) {
                  crossPhantoms++;
                }
              } else if (!allowedAdj[cand].has(mo)) {
                samePhantoms++;
              }
            }
            if (
              dom === 0 &&
              coastalNearestLand &&
              coastalNearestLand[cid] >= 0
            ) {
              if (!allowedAdj[cand].has(coastalNearestLand[cid])) {
                crossPhantoms++;
              }
            }
          }
          if (strictZeroPhantom && (crossPhantoms > 0 || samePhantoms > 0)) {
            continue;
          }
          if (!strictZeroPhantom && dom === 0 && samePhantoms > 0) {
            continue;
          }
          const score = crossPhantoms * 250 + samePhantoms * 120 - cnt;
          if (score < bestScore) {
            bestScore = score;
            bestOwner = cand;
          }
        }
        if (bestOwner >= 0) {
          owner[cid] = bestOwner;
          queue.splice(k, 1);
          progressed = true;
        }
      }
      if (!progressed) break;
    }
  };
  if (allowedAdj) {
    runPasses(true, 8);
    runPasses(false, 6);
  } else {
    runPasses(false, 12);
  }
}

export function seedCorridorsForDomain(
  mesh: FineMesh,
  owner: Int16Array,
  bestCost: Float32Array,
  mask: Uint8Array,
  seedCells: Int32Array,
  corridorCells: { cid: number; pIdx: number }[],
  edges: { a: number; b: number; dist: number }[],
  pidList: string[],
  nodeTypes: string[],
  nodePositions: Record<string, Point>,
  weight: Record<string, number>,
  ridge: Float32Array,
  allowedAdj: Set<number>[],
  medianSpacing: number,
): void {
  if (edges.length === 0) return;
  const maskedElevation = new Float32Array(mesh.cells.length);
  for (let i = 0; i < mesh.cells.length; i++) {
    maskedElevation[i] =
      mask[i] === 0 ? -1.0 : mask[i] === 1 || mask[i] === 2 ? 1.0 : -2.0;
  }
  const allPts = pidList.map((pid) => nodePositions[pid]);
  const repel = Math.max(20, medianSpacing * 0.42);
  const sorted = [...edges].sort((x, y) => x.dist - y.dist);

  for (const edge of sorted) {
    const sa = seedCells[edge.a];
    const sb = seedCells[edge.b];
    if (sa < 0 || sb < 0) continue;
    const thirdPts = allPts.filter((_, k) => k !== edge.a && k !== edge.b);
    const path = routeCorridorAStar(
      mesh,
      owner,
      allowedAdj,
      maskedElevation,
      ridge,
      sa,
      sb,
      edge.a,
      edge.b,
      nodeTypes[edge.a],
      nodeTypes[edge.b],
      thirdPts,
      repel,
    );
    if (!path || path.length < 2) continue;
    let pathLen = 0;
    for (let i = 1; i < path.length; i++) {
      const p1 = mesh.cells[path[i - 1]].center;
      const p2 = mesh.cells[path[i]].center;
      pathLen += Math.hypot(p2.x - p1.x, p2.y - p1.y);
    }
    if (pathLen > Math.max(90, edge.dist * 2.2)) continue;
    const domA = targetDomainFor(nodeTypes[edge.a]);
    const wa = weight[pidList[edge.a]] ?? 1;
    const wb = weight[pidList[edge.b]] ?? 1;
    const targetSplit = Math.max(
      0,
      Math.min(
        path.length - 2,
        Math.round(((path.length - 1) * wa) / (wa + wb)),
      ),
    );
    let maxA = 0;
    for (let i = 1; i < path.length - 1; i++) {
      const cid = path[i];
      if (owner[cid] === edge.a) {
        maxA = i;
        continue;
      }
      if (owner[cid] >= 0 || mask[cid] !== domA) break;
      if (
        !canClaimRespectingAll(
          mesh,
          owner,
          mask,
          allowedAdj,
          nodeTypes,
          edge.a,
          cid,
        )
      ) {
        break;
      }
      maxA = i;
    }
    let minB = path.length - 1;
    for (let i = path.length - 2; i >= 1; i--) {
      const cid = path[i];
      if (owner[cid] === edge.b) {
        minB = i;
        continue;
      }
      if (owner[cid] >= 0 || mask[cid] !== domA) break;
      if (
        !canClaimRespectingAll(
          mesh,
          owner,
          mask,
          allowedAdj,
          nodeTypes,
          edge.b,
          cid,
        )
      ) {
        break;
      }
      minB = i;
    }
    const meet =
      maxA >= minB - 1
        ? Math.max(minB - 1, Math.min(maxA, targetSplit))
        : targetSplit;
    for (let i = 1; i <= Math.min(maxA, meet); i++) {
      const cid = path[i];
      if (owner[cid] >= 0) continue;
      owner[cid] = edge.a;
      bestCost[cid] = 0.2;
      corridorCells.push({ cid, pIdx: edge.a });
    }
    for (let i = path.length - 2; i >= Math.max(minB, meet + 1); i--) {
      const cid = path[i];
      if (owner[cid] >= 0) continue;
      owner[cid] = edge.b;
      bestCost[cid] = 0.2;
      corridorCells.push({ cid, pIdx: edge.b });
    }
  }
}

export function extractDecorativeImpassable(
  mesh: FineMesh,
  mask: Uint8Array,
  owner: Int16Array,
  nodes: NodeLayer,
  options: BorderGenOptions,
): Point[][] {
  const n = mesh.cells.length;
  const compOwner = new Int16Array(n).fill(-1);
  let compCount = 0;
  for (let i = 0; i < n; i++) {
    if (mask[i] !== 2 || owner[i] >= 0 || compOwner[i] >= 0) continue;
    const compId = compCount++;
    const queue = [i];
    compOwner[i] = compId;
    for (let h = 0; h < queue.length; h++) {
      for (const m of mesh.cells[queue[h]].neighbors) {
        if (mask[m] === 2 && owner[m] < 0 && compOwner[m] < 0) {
          compOwner[m] = compId;
          queue.push(m);
        }
      }
    }
  }
  if (compCount === 0) return [];
  const fakeIds: string[] = [];
  const fakeNodes: NodeLayer = {
    powers: nodes.powers,
    provinces: {},
    startingUnits: [],
  };
  for (let c = 0; c < compCount; c++) {
    const id = `__DEC_${c}`;
    fakeIds.push(id);
    fakeNodes.provinces[id] = {
      id,
      name: id,
      type: 'IMPASSABLE',
      isSupplyCenter: false,
      homePower: null,
      coasts: [],
      armyAdj: [],
      fleetAdj: {},
    };
  }
  return Array.from(
    extractProvincePolygons(
      mesh,
      compOwner,
      fakeIds,
      fakeNodes,
      options,
    ).values(),
  ).filter((p) => p.length >= 3);
}
