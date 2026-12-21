/**
 * Clean terrain mask before province seeding:
 * - Any SEA pocket disconnected from the largest ocean basin becomes LAND (kills teleporting inland lakes).
 * - Any tiny isolated LAND speck smaller than `minIslandCells` becomes SEA (prevents 1-cell home SCs).
 */
export function cleanTerrainComponents(
  n: number,
  neighbors: number[][],
  isSeaCell: Uint8Array,
  minIslandCells = 4,
): void {
  const findComponents = (wantSea: number): number[][] => {
    const seen = new Uint8Array(n);
    const comps: number[][] = [];
    for (let i = 0; i < n; i++) {
      if (seen[i] || isSeaCell[i] !== wantSea) continue;
      const comp: number[] = [];
      const stack = [i];
      seen[i] = 1;
      while (stack.length > 0) {
        const u = stack.pop() as number;
        comp.push(u);
        for (const v of neighbors[u]) {
          if (!seen[v] && isSeaCell[v] === wantSea) {
            seen[v] = 1;
            stack.push(v);
          }
        }
      }
      comps.push(comp);
    }
    return comps;
  };

  // Keep only the largest contiguous sea basin; convert trapped inland lakes to land
  const seaComps = findComponents(1).sort((a, b) => b.length - a.length);
  for (let i = 1; i < seaComps.length; i++) {
    for (const cid of seaComps[i]) isSeaCell[cid] = 0;
  }

  // Convert tiny isolated land specks to sea so every province has meaningful playable area
  const landComps = findComponents(0).sort((a, b) => b.length - a.length);
  for (let i = 1; i < landComps.length; i++) {
    if (landComps[i].length < minIslandCells) {
      for (const cid of landComps[i]) isSeaCell[cid] = 1;
    }
  }

  // Re-check sea basins in case converting tiny islets created any pocket (rare)
  const finalSea = findComponents(1).sort((a, b) => b.length - a.length);
  for (let i = 1; i < finalSea.length; i++) {
    for (const cid of finalSea[i]) isSeaCell[cid] = 0;
  }
}

/** Keep only seed candidates inside sufficiently large connected components of their domain. */
export function filterPlayableDomainCells(
  n: number,
  neighbors: number[][],
  isSeaCell: Uint8Array,
  wantSea: number,
  minCells: number,
): number[] {
  const seen = new Uint8Array(n);
  const kept: number[] = [];
  for (let i = 0; i < n; i++) {
    if (seen[i] || isSeaCell[i] !== wantSea) continue;
    const comp: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length > 0) {
      const u = stack.pop() as number;
      comp.push(u);
      for (const v of neighbors[u]) {
        if (!seen[v] && isSeaCell[v] === wantSea) {
          seen[v] = 1;
          stack.push(v);
        }
      }
    }
    if (comp.length >= minCells) kept.push(...comp);
  }
  return kept;
}

/**
 * Guarantee every province owns strictly 1 edge-connected component of Voronoi cells:
 * any disconnected component (e.g. from Euclidean fallback or a corner pinch) is
 * reassigned to the largest touching neighbor of the same terrain domain, or absorbed
 * into the opposite domain if completely isolated.
 */
export function ensureSingleComponentOwners(
  n: number,
  neighbors: number[][],
  owner: Int16Array,
  seedCellByProv: number[],
  provIsSea: boolean[],
): void {
  const findCompsForOwner = (pIdx: number): number[][] => {
    const seen = new Uint8Array(n);
    const comps: number[][] = [];
    for (let i = 0; i < n; i++) {
      if (owner[i] !== pIdx || seen[i]) continue;
      const comp: number[] = [];
      const stack = [i];
      seen[i] = 1;
      while (stack.length > 0) {
        const u = stack.pop() as number;
        comp.push(u);
        for (const v of neighbors[u]) {
          if (owner[v] === pIdx && !seen[v]) {
            seen[v] = 1;
            stack.push(v);
          }
        }
      }
      comps.push(comp);
    }
    return comps;
  };

  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    for (let p = 0; p < seedCellByProv.length; p++) {
      const comps = findCompsForOwner(p);
      if (comps.length <= 1) continue;
      // Keep the component containing the seed (or the largest component)
      const seedCid = seedCellByProv[p];
      let keepIdx = comps.findIndex((c) => c.includes(seedCid));
      if (keepIdx < 0) {
        keepIdx = 0;
        for (let i = 1; i < comps.length; i++) {
          if (comps[i].length > comps[keepIdx].length) keepIdx = i;
        }
      }
      const domSea = provIsSea[p];
      for (let i = 0; i < comps.length; i++) {
        if (i === keepIdx) continue;
        const comp = comps[i];
        const compSet = new Set(comp);
        const sameCounts = new Map<number, number>();
        const anyCounts = new Map<number, number>();
        for (const u of comp) {
          for (const v of neighbors[u]) {
            if (compSet.has(v)) continue;
            const ov = owner[v];
            if (ov < 0 || ov === p) continue;
            anyCounts.set(ov, (anyCounts.get(ov) ?? 0) + 1);
            if (provIsSea[ov] === domSea) {
              sameCounts.set(ov, (sameCounts.get(ov) ?? 0) + 1);
            }
          }
        }
        const pickFrom = sameCounts.size > 0 ? sameCounts : anyCounts;
        let bestO = -1;
        let bestC = -1;
        for (const [o, c] of pickFrom.entries()) {
          if (c > bestC) {
            bestC = c;
            bestO = o;
          }
        }
        if (bestO >= 0) {
          for (const u of comp) owner[u] = bestO;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
}
