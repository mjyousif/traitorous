import type { Point } from '../../types/mapPack';
import type { FineMesh } from './fineMesh';
import { canClaimRespectingAll } from './maskedRepair';
import { routeCorridorAStar } from './organicCorridors';

function computeDomainComponents(
  mesh: FineMesh,
  mask: Uint8Array,
  dom: number,
): Int32Array {
  const comp = new Int32Array(mesh.cells.length).fill(-1);
  let nextId = 0;
  for (let i = 0; i < mesh.cells.length; i++) {
    if (mask[i] !== dom || comp[i] >= 0) continue;
    const cid = nextId++;
    comp[i] = cid;
    const q = [i];
    for (let h = 0; h < q.length; h++) {
      for (const m of mesh.cells[q[h]].neighbors) {
        if (mask[m] === dom && comp[m] < 0) {
          comp[m] = cid;
          q.push(m);
        }
      }
    }
  }
  return comp;
}

function findBeachheadPath(
  mesh: FineMesh,
  owner: Int16Array,
  mask: Uint8Array,
  maskedElevation: Float32Array,
  fromCid: number,
  toCid: number,
  pIdx: number,
  nodeTypes: string[],
  targetDom: number,
  allPts: Point[],
  ridge: Float32Array,
  allowedAdj: Set<number>[],
  repel: number,
): number[] | null {
  if (fromCid < 0) return null;
  if (fromCid === toCid) return [fromCid];
  const thirdPts = allPts.filter((_, k) => k !== pIdx);
  const path = routeCorridorAStar(
    mesh,
    owner,
    allowedAdj,
    maskedElevation,
    ridge,
    fromCid,
    toCid,
    pIdx,
    pIdx,
    nodeTypes[pIdx],
    nodeTypes[pIdx],
    thirdPts,
    repel,
  );
  if (!path || path.length < 2) return null;
  let pathLen = 0;
  for (let i = 1; i < path.length; i++) {
    const p1 = mesh.cells[path[i - 1]].center;
    const p2 = mesh.cells[path[i]].center;
    pathLen += Math.hypot(p2.x - p1.x, p2.y - p1.y);
  }
  const direct = Math.hypot(
    mesh.cells[toCid].center.x - mesh.cells[fromCid].center.x,
    mesh.cells[toCid].center.y - mesh.cells[fromCid].center.y,
  );
  if (pathLen > Math.max(90, direct * 2.2)) return null;

  for (let i = 1; i < path.length; i++) {
    const cid = path[i];
    if (owner[cid] === pIdx) continue;
    if (owner[cid] >= 0 || mask[cid] !== targetDom) return null;
    if (
      !canClaimRespectingAll(
        mesh,
        owner,
        mask,
        allowedAdj,
        nodeTypes,
        pIdx,
        cid,
      )
    ) {
      return null;
    }
  }
  return path;
}

function commitBeachheadPath(
  path: number[],
  owner: Int16Array,
  bestCost: Float32Array,
  corridorCells: { cid: number; pIdx: number }[],
  pIdx: number,
  cost = 0.2,
): void {
  for (let i = 1; i < path.length; i++) {
    const cid = path[i];
    if (owner[cid] === pIdx) continue;
    owner[cid] = pIdx;
    bestCost[cid] = cost;
    corridorCells.push({ cid, pIdx });
  }
}

export function reserveShorelineLandings(
  mesh: FineMesh,
  owner: Int16Array,
  bestCost: Float32Array,
  mask: Uint8Array,
  seedCells: Int32Array,
  corridorCells: { cid: number; pIdx: number }[],
  coastSeaPairs: { landIdx: number; seaIdx: number }[],
  pidList: string[],
  nodeTypes: string[],
  nodePositions: Record<string, Point>,
  ridge: Float32Array,
  allowedAdj: Set<number>[],
  medianSpacing: number,
): Map<string, number> {
  const landings = new Map<string, number>();
  const shorePairs: { lCid: number; sCid: number; mx: number; my: number }[] =
    [];
  for (const cell of mesh.cells) {
    if (mask[cell.id] !== 1) continue;
    for (const m of cell.neighbors) {
      if (mask[m] !== 0) continue;
      const sc = mesh.cells[m].center;
      shorePairs.push({
        lCid: cell.id,
        sCid: m,
        mx: (cell.center.x + sc.x) * 0.5,
        my: (cell.center.y + sc.y) * 0.5,
      });
    }
  }
  if (shorePairs.length === 0) return landings;

  const seaCompId = computeDomainComponents(mesh, mask, 0);
  const maskedElevation = new Float32Array(mesh.cells.length);
  for (let i = 0; i < mesh.cells.length; i++) {
    maskedElevation[i] =
      mask[i] === 0 ? -1.0 : mask[i] === 1 || mask[i] === 2 ? 1.0 : -2.0;
  }
  const allPts = pidList.map((pid) => nodePositions[pid]);
  const repel = Math.max(20, medianSpacing * 0.38);

  const sorted = [...coastSeaPairs].sort((x, y) => {
    const px = nodePositions[pidList[x.landIdx]];
    const sx = nodePositions[pidList[x.seaIdx]];
    const py = nodePositions[pidList[y.landIdx]];
    const sy = nodePositions[pidList[y.seaIdx]];
    return (
      Math.hypot(py.x - sy.x, py.y - sy.y) -
      Math.hypot(px.x - sx.x, px.y - sx.y)
    );
  });

  const reservedLand = new Set<number>();
  for (const { landIdx, seaIdx } of sorted) {
    const seaSeed = seedCells[seaIdx];
    if (seaSeed < 0) continue;
    const targetSeaComp = seaCompId[seaSeed];
    const lp = nodePositions[pidList[landIdx]];
    const sp = nodePositions[pidList[seaIdx]];
    const candidates: { lCid: number; sCid: number; score: number }[] = [];

    for (const sh of shorePairs) {
      if (reservedLand.has(sh.lCid)) continue;
      if (seaCompId[sh.sCid] !== targetSeaComp) continue;
      if (owner[sh.sCid] >= 0 && owner[sh.sCid] !== seaIdx) continue;
      const dLand = Math.hypot(sh.mx - lp.x, sh.my - lp.y);
      const dSea = Math.hypot(sh.mx - sp.x, sh.my - sp.y);
      let penalty = dLand * 1.15 + dSea * 0.9;
      for (let k = 0; k < allPts.length; k++) {
        if (k === landIdx || k === seaIdx) continue;
        const dk = Math.hypot(sh.mx - allPts[k].x, sh.my - allPts[k].y);
        const kIsLand = nodeTypes[k] !== 'SEA';
        if (kIsLand && dk < dLand * 0.98) {
          penalty += 600 + (dLand - dk) * 3;
        } else if (dk < Math.min(dLand, dSea) * 0.95) {
          penalty +=
            allowedAdj[seaIdx].has(k) && allowedAdj[landIdx].has(k) ? 90 : 240;
        }
      }
      candidates.push({ lCid: sh.lCid, sCid: sh.sCid, score: penalty });
    }
    if (candidates.length === 0) continue;
    candidates.sort((a, b) => a.score - b.score);

    const triedPts: Point[] = [];
    const minSep = mesh.pitch * 2.0;
    const maxScore = candidates[0].score + 260;
    let attempts = 0;
    for (const cand of candidates) {
      if (cand.score > maxScore) break;
      const cpt = mesh.cells[cand.sCid].center;
      if (triedPts.some((p) => Math.hypot(p.x - cpt.x, p.y - cpt.y) < minSep)) {
        continue;
      }
      triedPts.push(cpt);
      attempts++;
      if (attempts > 12) break;
      const path =
        cand.sCid === seaSeed
          ? [seaSeed]
          : findBeachheadPath(
              mesh,
              owner,
              mask,
              maskedElevation,
              seaSeed,
              cand.sCid,
              seaIdx,
              nodeTypes,
              0,
              allPts,
              ridge,
              allowedAdj,
              repel,
            );
      if (!path) continue;
      reservedLand.add(cand.lCid);
      landings.set(`${landIdx}|${seaIdx}`, cand.lCid);
      commitBeachheadPath(path, owner, bestCost, corridorCells, seaIdx, 0.18);
      break;
    }
  }
  return landings;
}

export function seedLandBeachheads(
  mesh: FineMesh,
  owner: Int16Array,
  bestCost: Float32Array,
  mask: Uint8Array,
  seedCells: Int32Array,
  corridorCells: { cid: number; pIdx: number }[],
  landings: Map<string, number>,
  pidList: string[],
  nodeTypes: string[],
  nodePositions: Record<string, Point>,
  ridge: Float32Array,
  allowedAdj: Set<number>[],
  medianSpacing: number,
): void {
  if (landings.size === 0) return;
  const maskedElevation = new Float32Array(mesh.cells.length);
  for (let i = 0; i < mesh.cells.length; i++) {
    maskedElevation[i] =
      mask[i] === 0 ? -1.0 : mask[i] === 1 || mask[i] === 2 ? 1.0 : -2.0;
  }
  const allPts = pidList.map((pid) => nodePositions[pid]);
  const repel = Math.max(20, medianSpacing * 0.38);
  const maxStraitHop = Math.max(95, medianSpacing * 1.15);

  for (const [key, lCid] of landings.entries()) {
    const [landStr, seaStr] = key.split('|');
    const landIdx = Number(landStr);
    const seaIdx = Number(seaStr);
    const landSeed = seedCells[landIdx];
    if (landSeed < 0 || owner[lCid] >= 0) continue;

    const path =
      lCid === landSeed
        ? [landSeed]
        : findBeachheadPath(
            mesh,
            owner,
            mask,
            maskedElevation,
            landSeed,
            lCid,
            landIdx,
            nodeTypes,
            1,
            allPts,
            ridge,
            allowedAdj,
            repel,
          );
    if (path) {
      commitBeachheadPath(path, owner, bestCost, corridorCells, landIdx, 0.18);
      continue;
    }

    const sPt = mesh.cells[landSeed].center;
    const lPt = mesh.cells[lCid].center;
    const direct = Math.hypot(lPt.x - sPt.x, lPt.y - sPt.y);
    if (direct > maxStraitHop) continue;
    const crossesWater = [0.25, 0.5, 0.75].some((t) => {
      const midCid = mesh.findNearestCell({
        x: sPt.x + (lPt.x - sPt.x) * t,
        y: sPt.y + (lPt.y - sPt.y) * t,
      });
      return mask[midCid] === 0;
    });
    if (
      crossesWater &&
      mesh.cells[lCid].neighbors.some((n) => owner[n] === seaIdx) &&
      canClaimRespectingAll(
        mesh,
        owner,
        mask,
        allowedAdj,
        nodeTypes,
        landIdx,
        lCid,
      )
    ) {
      owner[lCid] = landIdx;
      bestCost[lCid] = 0.15;
      corridorCells.push({ cid: lCid, pIdx: landIdx });
    }
  }
}
