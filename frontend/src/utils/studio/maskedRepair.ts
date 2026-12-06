import type { NodeLayer } from '../../types/mapPack';
import type { FineMesh } from './fineMesh';
import {
  applyCellFlip,
  buildContactCounts,
  canClaimWithMask,
  canSafelyFlipCell,
  convergeTopology,
  isSimplePoint,
} from './topologyRepair';

export {
  canClaimWithMask as canClaimRespectingAll,
  isSimplePoint as isSimpleInDomain,
};

/** Precompute nearest LAND/COAST node index for every SEA cell within 2 hops of land. */
export function buildCoastalNearestLand(
  mesh: FineMesh,
  mask: Uint8Array,
  pidList: string[],
  nodes: NodeLayer,
  positions: Record<string, { x: number; y: number }>,
): Int16Array {
  const n = mesh.cells.length;
  const nearLand = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (mask[i] !== 0) continue;
    let isCoastal = false;
    for (const m1 of mesh.cells[i].neighbors) {
      if (mask[m1] === 1) {
        isCoastal = true;
        break;
      }
      for (const m2 of mesh.cells[m1].neighbors) {
        if (mask[m2] === 1) {
          isCoastal = true;
          break;
        }
      }
      if (isCoastal) break;
    }
    if (isCoastal) nearLand[i] = 1;
  }

  const landIndices: number[] = [];
  for (let i = 0; i < pidList.length; i++) {
    const t = nodes.provinces[pidList[i]].type;
    if (t === 'COAST' || t === 'LAND') landIndices.push(i);
  }

  const nearest = new Int16Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (!nearLand[i]) continue;
    const c = mesh.cells[i].center;
    let best = -1;
    let bestD2 = Number.POSITIVE_INFINITY;
    for (const lIdx of landIndices) {
      const lp = positions[pidList[lIdx]];
      const d2 = (lp.x - c.x) ** 2 + (lp.y - c.y) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = lIdx;
      }
    }
    nearest[i] = best;
  }
  return nearest;
}

/** Run shared bidirectional convergence repair (Mode C) and topology-safe cellular smoothing. */
export function repairAndSmoothMasked(
  mesh: FineMesh,
  owner: Int16Array,
  mask: Uint8Array,
  allowedAdj: Set<number>[] | null,
  nodeTypes: string[],
  seedCells: Int32Array,
): void {
  if (allowedAdj) {
    convergeTopology(mesh, owner, mask, allowedAdj, nodeTypes, seedCells, 12);
  }

  const seedSet = new Set<number>(Array.from(seedCells));
  const contactCount = buildContactCounts(mesh, owner);

  for (let pass = 0; pass < 2; pass++) {
    for (const cell of mesh.cells) {
      const pIdx = owner[cell.id];
      if (pIdx < 0 || seedSet.has(cell.id)) continue;
      const dom = mask[cell.id];
      const counts = new Map<number, number>();
      let ownCount = 0;
      for (const nid of cell.neighbors) {
        if (mask[nid] !== dom) continue;
        const q = owner[nid];
        if (q === pIdx) ownCount++;
        else if (q >= 0) counts.set(q, (counts.get(q) ?? 0) + 1);
      }
      let topOwner = -1;
      let topCount = 0;
      for (const [q, cnt] of counts.entries()) {
        if (cnt > topCount) {
          topCount = cnt;
          topOwner = q;
        }
      }
      if (topOwner < 0 || topCount < Math.max(3, ownCount + 1)) continue;
      if (allowedAdj) {
        if (
          !canSafelyFlipCell(
            mesh,
            owner,
            mask,
            allowedAdj,
            nodeTypes,
            contactCount,
            seedSet,
            cell.id,
            pIdx,
            topOwner,
          )
        ) {
          continue;
        }
        applyCellFlip(mesh, owner, contactCount, cell.id, pIdx, topOwner);
      } else {
        if (!isSimplePoint(mesh, owner, cell.id, pIdx)) continue;
        owner[cell.id] = topOwner;
      }
    }
  }
}
