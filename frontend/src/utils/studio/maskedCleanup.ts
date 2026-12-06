import type { Point } from '../../types/mapPack';
import type { FineMesh } from './fineMesh';
import type { TerrainMaskClass } from './maskedSubdivider';

function isWaterDisconnectedLocally(
  mesh: FineMesh,
  mask: Uint8Array,
  blockedCid: number,
  w1: number,
  w2: number,
  maxDepth = 7,
): boolean {
  if (mesh.cells[w1].neighbors.includes(w2)) return false;
  const dist = new Map<number, number>([[w1, 0]]);
  const q = [w1];
  for (let h = 0; h < q.length; h++) {
    const cur = q[h];
    if (cur === w2) return false;
    const d = dist.get(cur) ?? 0;
    if (d >= maxDepth) continue;
    for (const m of mesh.cells[cur].neighbors) {
      if (m === blockedCid || mask[m] !== 0 || dist.has(m)) continue;
      dist.set(m, d + 1);
      q.push(m);
    }
  }
  return true;
}

function waterImpingesMultipleSides(
  mesh: FineMesh,
  cid: number,
  waterNbrs: number[],
  sampleTerrainMask: (pt: Point) => TerrainMaskClass,
): boolean {
  const poly = mesh.cells[cid].poly;
  const waterEdges: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (
      sampleTerrainMask({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 }) === 0
    ) {
      waterEdges.push(i);
    }
  }
  for (let i = 0; i < waterEdges.length; i++) {
    for (let j = i + 1; j < waterEdges.length; j++) {
      const diff = Math.abs(waterEdges[i] - waterEdges[j]);
      if (diff > 1 && diff < poly.length - 1) return true;
    }
  }
  const c = mesh.cells[cid].center;
  for (let i = 0; i < waterNbrs.length; i++) {
    const a = mesh.cells[waterNbrs[i]].center;
    const dax = a.x - c.x;
    const day = a.y - c.y;
    const la = Math.hypot(dax, day) || 1;
    for (let j = i + 1; j < waterNbrs.length; j++) {
      const b = mesh.cells[waterNbrs[j]].center;
      const dbx = b.x - c.x;
      const dby = b.y - c.y;
      const lb = Math.hypot(dbx, dby) || 1;
      if (
        (dax * dbx + day * dby) / (la * lb) < -0.35 &&
        waterEdges.length >= 1
      ) {
        return true;
      }
    }
  }
  return false;
}

function wouldSeverLandBorder(
  mesh: FineMesh,
  mask: Uint8Array,
  cid: number,
  landIndices: number[],
  pidList: string[],
  nodePositions: Record<string, Point>,
  allowedAdj: Set<number>[],
): boolean {
  const landNbrs = mesh.cells[cid].neighbors.filter((n) => mask[n] === 1);
  if (landNbrs.length < 2) return false;
  const landSet = new Set(landNbrs);
  const visited = new Set<number>();
  const groups: number[][] = [];
  for (const start of landNbrs) {
    if (visited.has(start)) continue;
    const grp = [start];
    visited.add(start);
    for (let h = 0; h < grp.length; h++) {
      for (const m of mesh.cells[grp[h]].neighbors) {
        if (landSet.has(m) && !visited.has(m)) {
          visited.add(m);
          grp.push(m);
        }
      }
    }
    groups.push(grp);
  }
  if (groups.length < 2) return false;

  const nearestSeedFor = (cellId: number): number => {
    const pt = mesh.cells[cellId].center;
    let best = -1;
    let bestD2 = Number.POSITIVE_INFINITY;
    for (const lIdx of landIndices) {
      const lp = nodePositions[pidList[lIdx]];
      const d2 = (lp.x - pt.x) ** 2 + (lp.y - pt.y) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = lIdx;
      }
    }
    return best;
  };

  for (let i = 0; i < groups.length; i++) {
    const s1 = nearestSeedFor(groups[i][0]);
    for (let j = i + 1; j < groups.length; j++) {
      const s2 = nearestSeedFor(groups[j][0]);
      if (s1 >= 0 && s2 >= 0 && (s1 === s2 || allowedAdj[s1].has(s2))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Un-pinch narrow 1-cell water channels (such as North Channel or Dover Strait) caused by
 * coarse mesh sampling while guarding required land-land adjacency borders like DEN-SWE.
 */
export function openPinchedStraits(
  mesh: FineMesh,
  mask: Uint8Array,
  seedCells: Int32Array,
  nodeTypes: string[],
  nodePositions: Record<string, Point>,
  pidList: string[],
  allowedAdj: Set<number>[],
  sampleTerrainMask: (pt: Point) => TerrainMaskClass,
): void {
  const seedSet = new Set<number>(Array.from(seedCells));
  const landIndices: number[] = [];
  for (let i = 0; i < pidList.length; i++) {
    if (nodeTypes[i] === 'LAND' || nodeTypes[i] === 'COAST')
      landIndices.push(i);
  }

  for (let pass = 0; pass < 2; pass++) {
    for (const targetMask of [2, 1] as const) {
      const toOpen: number[] = [];
      for (const cell of mesh.cells) {
        if (mask[cell.id] !== targetMask || seedSet.has(cell.id)) continue;
        const waterNbrs = cell.neighbors.filter((n) => mask[n] === 0);
        if (waterNbrs.length < 2) continue;
        let separates = false;
        for (let i = 0; i < waterNbrs.length && !separates; i++) {
          for (let j = i + 1; j < waterNbrs.length && !separates; j++) {
            if (
              isWaterDisconnectedLocally(
                mesh,
                mask,
                cell.id,
                waterNbrs[i],
                waterNbrs[j],
                7,
              )
            ) {
              separates = true;
            }
          }
        }
        if (!separates) continue;
        if (
          !waterImpingesMultipleSides(
            mesh,
            cell.id,
            waterNbrs,
            sampleTerrainMask,
          )
        ) {
          continue;
        }
        if (
          targetMask === 1 &&
          wouldSeverLandBorder(
            mesh,
            mask,
            cell.id,
            landIndices,
            pidList,
            nodePositions,
            allowedAdj,
          )
        ) {
          continue;
        }
        toOpen.push(cell.id);
      }
      for (const cid of toOpen) mask[cid] = 0;
    }
  }
}

function collectProvinceComponents(
  mesh: FineMesh,
  owner: Int16Array,
  nProvs: number,
): number[][][] {
  const visited = new Uint8Array(mesh.cells.length);
  const byProv: number[][][] = Array.from({ length: nProvs }, () => []);
  for (const cell of mesh.cells) {
    const p = owner[cell.id];
    if (p < 0 || visited[cell.id]) continue;
    const comp = [cell.id];
    visited[cell.id] = 1;
    for (let h = 0; h < comp.length; h++) {
      for (const m of mesh.cells[comp[h]].neighbors) {
        if (!visited[m] && owner[m] === p) {
          visited[m] = 1;
          comp.push(m);
        }
      }
    }
    byProv[p].push(comp);
  }
  return byProv;
}

function fillFromSameDomainNeighbors(
  mesh: FineMesh,
  owner: Int16Array,
  mask: Uint8Array,
  allowedAdj: Set<number>[] | null,
  nodeTypes: string[],
  domains: Set<number>,
): void {
  const queue: number[] = [];
  for (let i = 0; i < mesh.cells.length; i++) {
    if (owner[i] < 0 && domains.has(mask[i])) queue.push(i);
  }
  for (let pass = 0; pass < 16 && queue.length > 0; pass++) {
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
        let phantoms = 0;
        if (allowedAdj) {
          for (const m of mesh.cells[cid].neighbors) {
            const mo = owner[m];
            if (mo < 0 || mo === cand) continue;
            if (
              !allowedAdj[cand].has(mo) ||
              (mask[m] === 0 && nodeTypes[cand] === 'LAND')
            ) {
              phantoms++;
            }
          }
        }
        const score = phantoms * 200 - cnt;
        if (score < bestScore) {
          bestScore = score;
          bestOwner = cand;
        }
      }
      if (bestOwner >= 0 && !(allowedAdj && dom === 0 && bestScore >= 100)) {
        owner[cid] = bestOwner;
        queue.splice(k, 1);
        progressed = true;
      }
    }
    if (!progressed) break;
  }
}

function isWithinLandHops(
  mesh: FineMesh,
  mask: Uint8Array,
  startCells: number[],
  targetSet: Set<number>,
  maxHops = 6,
): boolean {
  const dist = new Map<number, number>();
  const q: number[] = [];
  for (const cid of startCells) {
    dist.set(cid, 0);
    q.push(cid);
  }
  for (let h = 0; h < q.length; h++) {
    const cur = q[h];
    const d = dist.get(cur) ?? 0;
    if (d >= maxHops) continue;
    for (const m of mesh.cells[cur].neighbors) {
      if (targetSet.has(m)) return true;
      if ((mask[m] === 1 || mask[m] === 2) && !dist.has(m)) {
        dist.set(m, d + 1);
        q.push(m);
      }
    }
  }
  return false;
}

/** Purge unintended disconnected exclaves and resolve all remaining unclaimed land/sea cells. */
export function cleanupMaskedComponents(
  mesh: FineMesh,
  owner: Int16Array,
  mask: Uint8Array,
  seedCells: Int32Array,
  nodeTypes: string[],
  nodePositions: Record<string, Point>,
  pidList: string[],
  allowedAdj: Set<number>[] | null,
  medianSpacing: number,
): void {
  const byProv = collectProvinceComponents(mesh, owner, pidList.length);
  for (let p = 0; p < pidList.length; p++) {
    const comps = byProv[p];
    if (comps.length <= 1) continue;
    const seed = seedCells[p];
    let primaryIdx = comps.findIndex((c) => c.includes(seed));
    if (primaryIdx < 0) {
      primaryIdx = 0;
      for (let i = 1; i < comps.length; i++) {
        if (comps[i].length > comps[primaryIdx].length) primaryIdx = i;
      }
    }
    for (let i = 0; i < comps.length; i++) {
      if (i === primaryIdx) continue;
      const comp = comps[i];
      let keep =
        nodeTypes[p] !== 'SEA' &&
        comp.some((cid) =>
          mesh.cells[cid].neighbors.some((m) => mask[m] === 0),
        ) &&
        !isWithinLandHops(mesh, mask, comps[primaryIdx], new Set(comp), 6);
      if (keep && allowedAdj) {
        for (const cid of comp) {
          for (const m of mesh.cells[cid].neighbors) {
            const q = owner[m];
            if (q >= 0 && q !== p && !allowedAdj[p].has(q)) {
              keep = false;
              break;
            }
          }
          if (!keep) break;
        }
      }
      if (!keep) {
        for (const cid of comp) owner[cid] = -1;
      }
    }
  }

  fillFromSameDomainNeighbors(
    mesh,
    owner,
    mask,
    allowedAdj,
    nodeTypes,
    new Set([0, 1, 2]),
  );

  for (const dom of [0, 1] as const) {
    const visited = new Uint8Array(mesh.cells.length);
    for (let i = 0; i < mesh.cells.length; i++) {
      if (owner[i] >= 0 || mask[i] !== dom || visited[i]) continue;
      const comp = [i];
      visited[i] = 1;
      for (let h = 0; h < comp.length; h++) {
        for (const m of mesh.cells[comp[h]].neighbors) {
          if (!visited[m] && owner[m] < 0 && mask[m] === dom) {
            visited[m] = 1;
            comp.push(m);
          }
        }
      }
      if (dom === 0) {
        const adjSeas = new Set<number>();
        const counts = new Map<string, number>();
        for (const cid of comp) {
          for (const m of mesh.cells[cid].neighbors) {
            if (mask[m] === 0) {
              if (owner[m] >= 0) adjSeas.add(owner[m]);
            } else {
              const key = `${mask[m]}|${owner[m]}`;
              counts.set(key, (counts.get(key) ?? 0) + 1);
            }
          }
        }
        let bestKey = '1|-1';
        let bestScore = Number.NEGATIVE_INFINITY;
        for (const [k, cnt] of counts.entries()) {
          const [, ownerStr] = k.split('|');
          const candOwner = Number(ownerStr);
          let rank = cnt;
          if (candOwner >= 0 && nodeTypes[candOwner] === 'COAST') {
            const noSeaPhantom =
              !allowedAdj ||
              Array.from(adjSeas).every((s) => allowedAdj[candOwner].has(s));
            if (noSeaPhantom) rank += 1000;
          }
          if (rank > bestScore) {
            bestScore = rank;
            bestKey = k;
          }
        }
        const [newMaskStr, newOwnerStr] = bestKey.split('|');
        const newMask = Number(newMaskStr);
        const newOwner = Number(newOwnerStr);
        for (const cid of comp) {
          mask[cid] = newMask === 2 && newOwner < 0 ? 2 : newMask;
          owner[cid] = newOwner;
        }
      } else {
        const adjSeas = new Set<number>();
        const adjAll = new Set<number>();
        let cx = 0;
        let cy = 0;
        for (const cid of comp) {
          cx += mesh.cells[cid].center.x;
          cy += mesh.cells[cid].center.y;
          for (const m of mesh.cells[cid].neighbors) {
            const mo = owner[m];
            if (mo < 0) continue;
            adjAll.add(mo);
            if (nodeTypes[mo] === 'SEA') adjSeas.add(mo);
          }
        }
        cx /= comp.length;
        cy /= comp.length;
        const maxDist = medianSpacing * 2.5;
        let bestCoast = -1;
        let bestDist = Number.POSITIVE_INFINITY;
        for (let p = 0; p < pidList.length; p++) {
          if (nodeTypes[p] !== 'COAST') continue;
          const pt = nodePositions[pidList[p]];
          const d = Math.hypot(pt.x - cx, pt.y - cy);
          if (d > maxDist || d >= bestDist) continue;
          const ok =
            !allowedAdj ||
            Array.from(adjAll).every((s) => s === p || allowedAdj[p].has(s));
          if (ok && (adjSeas.size > 0 || adjAll.size === 0)) {
            bestDist = d;
            bestCoast = p;
          }
        }
        if (bestCoast >= 0) {
          for (const cid of comp) owner[cid] = bestCoast;
        } else {
          for (const cid of comp) {
            mask[cid] = 2;
            owner[cid] = -1;
          }
        }
      }
    }
  }
}
