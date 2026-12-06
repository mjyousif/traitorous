import type { FineMesh } from './fineMesh';

export function canClaimWithMask(
  mesh: FineMesh,
  owner: Int16Array,
  mask: Uint8Array | null,
  allowedAdj: Set<number>[] | null,
  nodeTypes: string[],
  pIdx: number,
  cellId: number,
): boolean {
  if (!allowedAdj) return true;
  const pDom =
    mask &&
    (nodeTypes[pIdx] === 'SEA' ? 0 : nodeTypes[pIdx] === 'IMPASSABLE' ? 2 : 1);
  const allowed = allowedAdj[pIdx];
  const nbrs = mesh.cells[cellId].neighbors;
  for (let i = 0; i < nbrs.length; i++) {
    const m = nbrs[i];
    const q = owner[m];
    if (q < 0 || q === pIdx) continue;
    if (mask && pDom === 1 && mask[m] === 0 && nodeTypes[pIdx] === 'LAND') {
      return false;
    }
    if (!allowed.has(q)) return false;
  }
  return true;
}

export function isSimplePoint(
  mesh: FineMesh,
  owner: Int16Array,
  cellId: number,
  pIdx: number,
): boolean {
  const nbrs = mesh.cells[cellId].neighbors;
  const pNbrs: number[] = [];
  for (let i = 0; i < nbrs.length; i++) {
    if (owner[nbrs[i]] === pIdx) pNbrs.push(nbrs[i]);
  }
  if (pNbrs.length === 0) return false;
  if (pNbrs.length === 1) return true;
  const pSet = new Set(pNbrs);
  const visited = new Set<number>([pNbrs[0]]);
  const queue = [pNbrs[0]];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    for (const m of mesh.cells[cur].neighbors) {
      if (pSet.has(m) && !visited.has(m)) {
        visited.add(m);
        queue.push(m);
      }
    }
  }
  return visited.size === pNbrs.length;
}

export function buildContactCounts(
  mesh: FineMesh,
  owner: Int16Array,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const cell of mesh.cells) {
    const oa = owner[cell.id];
    if (oa < 0) continue;
    for (const nid of cell.neighbors) {
      if (nid <= cell.id) continue;
      const ob = owner[nid];
      if (ob >= 0 && ob !== oa) {
        const k = oa < ob ? `${oa}|${ob}` : `${ob}|${oa}`;
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }
  }
  return counts;
}

function phantomDegreeForCell(
  mesh: FineMesh,
  owner: Int16Array,
  mask: Uint8Array | null,
  allowedAdj: Set<number>[],
  nodeTypes: string[],
  pIdx: number,
  cellId: number,
): number {
  const pDom =
    mask &&
    (nodeTypes[pIdx] === 'SEA' ? 0 : nodeTypes[pIdx] === 'IMPASSABLE' ? 2 : 1);
  let bad = 0;
  for (const nid of mesh.cells[cellId].neighbors) {
    const q = owner[nid];
    if (q < 0 || q === pIdx) continue;
    if (!allowedAdj[pIdx].has(q)) bad++;
    else if (
      mask &&
      pDom === 1 &&
      mask[nid] === 0 &&
      nodeTypes[pIdx] === 'LAND'
    ) {
      bad++;
    }
  }
  return bad;
}

export function canSafelyFlipCell(
  mesh: FineMesh,
  owner: Int16Array,
  mask: Uint8Array | null,
  allowedAdj: Set<number>[],
  nodeTypes: string[],
  contactCount: Map<string, number>,
  seedSet: Set<number>,
  cellId: number,
  fromIdx: number,
  toIdx: number,
  allowLessBad = false,
): boolean {
  if (seedSet.has(cellId)) return false;
  if (
    mask &&
    mask[cellId] !==
      (nodeTypes[toIdx] === 'SEA'
        ? 0
        : nodeTypes[toIdx] === 'IMPASSABLE'
          ? 2
          : 1)
  ) {
    return false;
  }
  if (!isSimplePoint(mesh, owner, cellId, fromIdx)) return false;

  const newBad = phantomDegreeForCell(
    mesh,
    owner,
    mask,
    allowedAdj,
    nodeTypes,
    toIdx,
    cellId,
  );
  if (allowLessBad) {
    const oldBad = phantomDegreeForCell(
      mesh,
      owner,
      mask,
      allowedAdj,
      nodeTypes,
      fromIdx,
      cellId,
    );
    if (newBad >= oldBad) return false;
  } else if (newBad > 0) {
    return false;
  }

  const delta = new Map<string, number>();
  for (const nid of mesh.cells[cellId].neighbors) {
    const no = owner[nid];
    if (no < 0) continue;
    if (no === fromIdx && allowedAdj[fromIdx].has(toIdx)) {
      const k = fromIdx < toIdx ? `${fromIdx}|${toIdx}` : `${toIdx}|${fromIdx}`;
      delta.set(k, (delta.get(k) ?? 0) + 1);
    } else if (no !== fromIdx && allowedAdj[fromIdx].has(no)) {
      const k = fromIdx < no ? `${fromIdx}|${no}` : `${no}|${fromIdx}`;
      delta.set(k, (delta.get(k) ?? 0) - 1);
    }
  }
  for (const [k, d] of delta.entries()) {
    if ((contactCount.get(k) ?? 0) + d < 1) return false;
  }
  return true;
}

export function applyCellFlip(
  mesh: FineMesh,
  owner: Int16Array,
  contactCount: Map<string, number>,
  cellId: number,
  fromIdx: number,
  toIdx: number,
): void {
  for (const nid of mesh.cells[cellId].neighbors) {
    const no = owner[nid];
    if (no < 0) continue;
    if (no !== fromIdx) {
      const k = fromIdx < no ? `${fromIdx}|${no}` : `${no}|${fromIdx}`;
      contactCount.set(k, (contactCount.get(k) ?? 0) - 1);
    }
    if (no !== toIdx) {
      const k = toIdx < no ? `${toIdx}|${no}` : `${no}|${toIdx}`;
      contactCount.set(k, (contactCount.get(k) ?? 0) + 1);
    }
  }
  owner[cellId] = toIdx;
}

function findBridgeChain(
  mesh: FineMesh,
  owner: Int16Array,
  mask: Uint8Array | null,
  allowedAdj: Set<number>[],
  nodeTypes: string[],
  contactCount: Map<string, number>,
  seedSet: Set<number>,
  srcIdx: number,
  targetIdx: number,
  maxHops: number,
): number[] | null {
  const srcDom =
    nodeTypes[srcIdx] === 'SEA'
      ? 0
      : nodeTypes[srcIdx] === 'IMPASSABLE'
        ? 2
        : 1;
  const dist = new Int8Array(mesh.cells.length).fill(-1);
  const parent = new Int32Array(mesh.cells.length).fill(-1);
  const queue: number[] = [];

  for (const cell of mesh.cells) {
    if (owner[cell.id] !== srcIdx) continue;
    for (const nid of cell.neighbors) {
      if (dist[nid] >= 0) continue;
      if (mask && mask[nid] !== srcDom) continue;
      const d = owner[nid];
      if (d < 0 || d === srcIdx || seedSet.has(nid)) continue;
      if (
        !canSafelyFlipCell(
          mesh,
          owner,
          mask,
          allowedAdj,
          nodeTypes,
          contactCount,
          seedSet,
          nid,
          d,
          srcIdx,
        )
      ) {
        continue;
      }
      dist[nid] = 1;
      queue.push(nid);
    }
  }

  for (let h = 0; h < queue.length; h++) {
    const cur = queue[h];
    if (mesh.cells[cur].neighbors.some((m) => owner[m] === targetIdx)) {
      const chain: number[] = [];
      let p = cur;
      while (p >= 0) {
        chain.push(p);
        p = parent[p];
      }
      return chain.reverse();
    }
    if (dist[cur] >= maxHops) continue;
    for (const nid of mesh.cells[cur].neighbors) {
      if (dist[nid] >= 0) continue;
      if (mask && mask[nid] !== srcDom) continue;
      const d = owner[nid];
      if (d < 0 || d === srcIdx || seedSet.has(nid)) continue;
      if (!allowedAdj[srcIdx].has(d) && dist[cur] >= 2) continue;
      dist[nid] = dist[cur] + 1;
      parent[nid] = cur;
      queue.push(nid);
    }
  }
  return null;
}

/**
 * Shared bidirectional convergence loop: alternates phantom cell reassignment (on either side
 * of a forbidden boundary) and up-to-18-hop BFS missing-contact bridging until converged.
 */
export function convergeTopology(
  mesh: FineMesh,
  owner: Int16Array,
  mask: Uint8Array | null,
  allowedAdj: Set<number>[],
  nodeTypes: string[],
  seedCells: Int32Array,
  maxIters = 12,
): void {
  const seedSet = new Set<number>(Array.from(seedCells));
  const contactCount = buildContactCounts(mesh, owner);
  const keyOf = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  for (let iter = 0; iter < maxIters; iter++) {
    let changed = false;

    // 1. Bidirectional phantom elimination (try cell first, then opposing side's neighbor)
    for (const cell of mesh.cells) {
      const p = owner[cell.id];
      if (p < 0) continue;
      const bad = phantomDegreeForCell(
        mesh,
        owner,
        mask,
        allowedAdj,
        nodeTypes,
        p,
        cell.id,
      );
      if (bad === 0) continue;

      let flipped = false;
      const domP = mask ? mask[cell.id] : -1;
      for (const nid of cell.neighbors) {
        const alt = owner[nid];
        if (alt < 0 || alt === p) continue;
        if (mask && mask[nid] !== domP) continue;
        if (
          canSafelyFlipCell(
            mesh,
            owner,
            mask,
            allowedAdj,
            nodeTypes,
            contactCount,
            seedSet,
            cell.id,
            p,
            alt,
            true,
          )
        ) {
          applyCellFlip(mesh, owner, contactCount, cell.id, p, alt);
          changed = true;
          flipped = true;
          break;
        }
      }
      if (flipped) continue;

      // Try opposite-side cleanup on offending neighbor cells
      for (const qCid of cell.neighbors) {
        const q = owner[qCid];
        if (q < 0 || q === p) continue;
        if (allowedAdj[p].has(q)) continue;
        const domQ = mask ? mask[qCid] : -1;
        for (const qn of mesh.cells[qCid].neighbors) {
          const altQ = owner[qn];
          if (altQ < 0 || altQ === q) continue;
          if (mask && mask[qn] !== domQ) continue;
          if (
            canSafelyFlipCell(
              mesh,
              owner,
              mask,
              allowedAdj,
              nodeTypes,
              contactCount,
              seedSet,
              qCid,
              q,
              altQ,
              true,
            )
          ) {
            applyCellFlip(mesh, owner, contactCount, qCid, q, altQ);
            changed = true;
            break;
          }
        }
      }
    }

    // 2. Bidirectional missing-contact bridging (up to 6 hops cleanly)
    for (let a = 0; a < allowedAdj.length; a++) {
      for (const b of allowedAdj[a]) {
        if (a > b) continue;
        if ((contactCount.get(keyOf(a, b)) ?? 0) >= 1) continue;
        const cAB = findBridgeChain(
          mesh,
          owner,
          mask,
          allowedAdj,
          nodeTypes,
          contactCount,
          seedSet,
          a,
          b,
          8,
        );
        const cBA = findBridgeChain(
          mesh,
          owner,
          mask,
          allowedAdj,
          nodeTypes,
          contactCount,
          seedSet,
          b,
          a,
          8,
        );
        const chosen =
          cAB && (!cBA || cAB.length <= cBA.length)
            ? { src: a, chain: cAB }
            : cBA
              ? { src: b, chain: cBA }
              : null;
        if (!chosen) continue;
        for (const cid of chosen.chain) {
          const d = owner[cid];
          if (
            d >= 0 &&
            d !== chosen.src &&
            canSafelyFlipCell(
              mesh,
              owner,
              mask,
              allowedAdj,
              nodeTypes,
              contactCount,
              seedSet,
              cid,
              d,
              chosen.src,
              false,
            )
          ) {
            applyCellFlip(mesh, owner, contactCount, cid, d, chosen.src);
            changed = true;
          } else {
            break;
          }
        }
      }
    }

    if (!changed) break;
  }
}
