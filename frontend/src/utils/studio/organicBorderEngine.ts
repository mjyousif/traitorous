import type { MapViewBox, NodeLayer, Point } from '../../types/mapPack';
import { buildFineMesh, type FineMesh } from './fineMesh';
import { extractProvinceMultiPolygons } from './organicBoundaryMerge';
import { MinHeap, routeCorridorAStar } from './organicCorridors';
import { computeDensityMetrics, computePhysicalFields } from './organicField';
import { edgesFromNodeLayer } from './planarGraph';
import type { BorderGenOptions, StudioEdge } from './studioTypes';
import { convergeTopology } from './topologyRepair';

function canClaimStrictly(
  mesh: FineMesh,
  owner: Int16Array,
  allowedAdj: Set<number>[],
  pIdx: number,
  cellId: number,
): boolean {
  const nbrs = mesh.cells[cellId].neighbors;
  const allowed = allowedAdj[pIdx];
  for (let i = 0; i < nbrs.length; i++) {
    const q = owner[nbrs[i]];
    if (q >= 0 && q !== pIdx && !allowed.has(q)) {
      return false;
    }
  }
  return true;
}

function isLocalSimplePoint(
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
    const cn = mesh.cells[cur].neighbors;
    for (let i = 0; i < cn.length; i++) {
      const m = cn[i];
      if (pSet.has(m) && !visited.has(m)) {
        visited.add(m);
        queue.push(m);
      }
    }
  }
  return visited.size === pNbrs.length;
}

function elevationMultiplier(pType: string, elev: number): number {
  if (pType === 'SEA') {
    return elev <= 0 ? 0.72 : 1.0 + Math.min(4, elev * 4.5);
  }
  if (pType === 'IMPASSABLE') {
    return elev >= 0 ? 0.88 : 1.0 + Math.min(4, -elev * 3.8);
  }
  return elev >= 0 ? 0.76 : 1.0 + Math.min(4.5, -elev * 4.2);
}

export interface OrganicBuildResult {
  cells: Map<string, Point[]>;
  multiCells: Map<string, Point[][]>;
  meshCells: number;
  unclaimedCells: number;
}

/**
 * Synthesize topology-guided organic province borders over a fine jittered-hex micro-mesh:
 * zero Europe-specific hardcoding, automatic local-density growth weights, curved A*
 * edge spines for non-straight-planar geographies, strict zero-phantom flood-fill, and
 * terrain-aware chain smoothing.
 */
export function buildOrganicBorderCells(
  nodes: NodeLayer,
  nodePositions: Record<string, Point>,
  viewBox: MapViewBox,
  options: BorderGenOptions,
  studioEdges?: StudioEdge[],
): OrganicBuildResult {
  const pidList = Object.keys(nodes.provinces).filter((id) =>
    Boolean(nodePositions[id]),
  );
  const pidToIdx = new Map<string, number>();
  pidList.forEach((pid, idx) => pidToIdx.set(pid, idx));

  const baseEdges = studioEdges ?? edgesFromNodeLayer(nodes);
  const targetCells = Math.max(2200, Math.min(3600, pidList.length * 46));
  const mesh = buildFineMesh(viewBox, options.seed, targetCells);
  const { localSpacing, medianSpacing, weight } = computeDensityMetrics(
    nodes,
    nodePositions,
    baseEdges,
  );
  const { elevation, ridge } = computePhysicalFields(
    mesh,
    nodes,
    nodePositions,
    localSpacing,
    medianSpacing,
    options,
  );

  // Build allowed adjacency sets (both navigable and explicit impassable 'border' edges)
  const allowedAdj: Set<number>[] = Array.from(
    { length: pidList.length },
    () => new Set<number>(),
  );
  const uniqueEdges: { a: number; b: number; tier: number; dist: number }[] =
    [];
  const edgePairSeen = new Set<string>();

  for (const e of baseEdges) {
    const a = pidToIdx.get(e.from);
    const b = pidToIdx.get(e.to);
    if (a === undefined || b === undefined || a === b) continue;
    allowedAdj[a].add(b);
    allowedAdj[b].add(a);
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = `${lo}|${hi}`;
    if (edgePairSeen.has(key)) continue;
    edgePairSeen.add(key);
    const ta = nodes.provinces[pidList[a]].type;
    const tb = nodes.provinces[pidList[b]].type;
    const tier =
      ta === 'SEA' && tb === 'SEA' ? 2 : ta === 'SEA' || tb === 'SEA' ? 1 : 0;
    const pa = nodePositions[pidList[a]];
    const pb = nodePositions[pidList[b]];
    uniqueEdges.push({
      a,
      b,
      tier,
      dist: Math.hypot(pa.x - pb.x, pa.y - pb.y),
    });
  }

  // Unlinked IMPASSABLE nodes get nearest-4 neighbors in allowedAdj so mountains sit cleanly
  for (let i = 0; i < pidList.length; i++) {
    if (
      nodes.provinces[pidList[i]].type === 'IMPASSABLE' &&
      allowedAdj[i].size === 0
    ) {
      const pi = nodePositions[pidList[i]];
      const nearest = pidList
        .map((other, j) => ({
          j,
          d: Math.hypot(
            nodePositions[other].x - pi.x,
            nodePositions[other].y - pi.y,
          ),
        }))
        .filter((x) => x.j !== i)
        .sort((x, y) => x.d - y.d)
        .slice(0, 4);
      for (const n of nearest) {
        allowedAdj[i].add(n.j);
        allowedAdj[n.j].add(i);
      }
    }
  }

  const nCells = mesh.cells.length;
  const owner = new Int16Array(nCells).fill(-1);
  const seedCells = new Int32Array(pidList.length).fill(-1);
  const bestCost = new Float32Array(nCells).fill(Number.POSITIVE_INFINITY);

  // 1. Seed placement (handle ultra-close nodes without overwriting seeds)
  for (let i = 0; i < pidList.length; i++) {
    const pt = nodePositions[pidList[i]];
    let cid = mesh.findNearestCell(pt);
    if (owner[cid] >= 0) {
      let alt = -1;
      let altD = Number.POSITIVE_INFINITY;
      for (const c of mesh.cells) {
        if (owner[c.id] >= 0) continue;
        const d = Math.hypot(c.center.x - pt.x, c.center.y - pt.y);
        if (d < altD) {
          altD = d;
          alt = c.id;
        }
      }
      if (alt >= 0) cid = alt;
    }
    seedCells[i] = cid;
    owner[cid] = i;
    bestCost[cid] = 0;
  }

  // 2. Curved A* corridor routing in 3 tiers (land -> coast -> sea)
  uniqueEdges.sort((x, y) => x.tier - y.tier || x.dist - y.dist);
  const allPts = pidList.map((pid) => nodePositions[pid]);
  const repelRadius = Math.max(22, medianSpacing * 0.45);
  const corridorCells: { cid: number; pIdx: number }[] = [];

  for (const edge of uniqueEdges) {
    const sa = seedCells[edge.a];
    const sb = seedCells[edge.b];
    if (sa < 0 || sb < 0) continue;
    const thirdPts: Point[] = [];
    for (let k = 0; k < allPts.length; k++) {
      if (k !== edge.a && k !== edge.b) thirdPts.push(allPts[k]);
    }
    const path = routeCorridorAStar(
      mesh,
      owner,
      allowedAdj,
      elevation,
      ridge,
      sa,
      sb,
      edge.a,
      edge.b,
      nodes.provinces[pidList[edge.a]].type,
      nodes.provinces[pidList[edge.b]].type,
      thirdPts,
      repelRadius,
    );
    if (!path || path.length < 2) continue;

    const wa = weight[pidList[edge.a]] ?? 1;
    const wb = weight[pidList[edge.b]] ?? 1;
    const targetSplit = Math.max(
      0,
      Math.min(
        path.length - 2,
        Math.round(((path.length - 1) * wa) / (wa + wb)),
      ),
    );

    // Find maximal contiguous strict-valid prefix for `a` and suffix for `b`
    let maxA = 0;
    for (let i = 1; i < path.length - 1; i++) {
      const cid = path[i];
      if (owner[cid] === edge.a) {
        maxA = i;
        continue;
      }
      if (owner[cid] >= 0) break;
      if (!canClaimStrictly(mesh, owner, allowedAdj, edge.a, cid)) break;
      maxA = i;
    }

    let minB = path.length - 1;
    for (let i = path.length - 2; i >= 1; i--) {
      const cid = path[i];
      if (owner[cid] === edge.b) {
        minB = i;
        continue;
      }
      if (owner[cid] >= 0) break;
      if (!canClaimStrictly(mesh, owner, allowedAdj, edge.b, cid)) break;
      minB = i;
    }

    const meet =
      maxA >= minB - 1
        ? Math.max(minB - 1, Math.min(maxA, targetSplit))
        : targetSplit;
    const endA = Math.min(maxA, meet);
    const startB = Math.max(minB, meet + 1);

    for (let i = 1; i <= endA; i++) {
      const cid = path[i];
      if (owner[cid] >= 0) continue;
      owner[cid] = edge.a;
      bestCost[cid] = 0.2;
      corridorCells.push({ cid, pIdx: edge.a });
    }
    for (let i = path.length - 2; i >= startB; i--) {
      const cid = path[i];
      if (owner[cid] >= 0) continue;
      owner[cid] = edge.b;
      bestCost[cid] = 0.2;
      corridorCells.push({ cid, pIdx: edge.b });
    }
  }

  // 3. Anisotropic Priority-Queue Flood-Fill with Strict Zero-Phantom Guard
  const heap = new MinHeap();
  for (let i = 0; i < pidList.length; i++) {
    if (seedCells[i] >= 0) heap.push(0, seedCells[i], i);
  }
  for (const cc of corridorCells) {
    const sPt = mesh.cells[seedCells[cc.pIdx]].center;
    const cPt = mesh.cells[cc.cid].center;
    const w = weight[pidList[cc.pIdx]] ?? 1;
    const d = (Math.hypot(cPt.x - sPt.x, cPt.y - sPt.y) * 0.22) / w;
    bestCost[cc.cid] = d;
    heap.push(d, cc.cid, cc.pIdx);
  }

  const meander = options.inlandMeander ?? 0.35;
  while (heap.size > 0) {
    const { cost: curCost, cellId: u, ownerIdx: pIdx } = heap.pop();
    if (curCost > bestCost[u] + 1e-6) continue;
    const pType = nodes.provinces[pidList[pIdx]].type;
    const w = weight[pidList[pIdx]] ?? 1;
    const uc = mesh.cells[u].center;
    const nbrs = mesh.cells[u].neighbors;

    for (let i = 0; i < nbrs.length; i++) {
      const v = nbrs[i];
      if (owner[v] >= 0) continue;
      if (!canClaimStrictly(mesh, owner, allowedAdj, pIdx, v)) continue;
      const vc = mesh.cells[v].center;
      const dist = Math.hypot(vc.x - uc.x, vc.y - uc.y);
      const eMult = elevationMultiplier(pType, elevation[v]);
      const rMult = 1 + meander * 1.45 * ridge[v];
      const nextCost = curCost + (dist / w) * eMult * rMult;
      if (nextCost < bestCost[v]) {
        bestCost[v] = nextCost;
        owner[v] = pIdx;
        heap.push(nextCost, v, pIdx);
      }
    }
  }

  // 4. Stray gap fill: assign remaining trapped micro-cells while preferring SEA buffers
  const unclaimedQueue: number[] = [];
  for (let i = 0; i < nCells; i++) {
    if (owner[i] < 0) unclaimedQueue.push(i);
  }
  for (let pass = 0; pass < 6 && unclaimedQueue.length > 0; pass++) {
    let progressed = false;
    for (let k = unclaimedQueue.length - 1; k >= 0; k--) {
      const cid = unclaimedQueue[k];
      const nbrs = mesh.cells[cid].neighbors;
      const candCounts = new Map<number, number>();
      for (const m of nbrs) {
        if (owner[m] >= 0)
          candCounts.set(owner[m], (candCounts.get(owner[m]) ?? 0) + 1);
      }
      if (candCounts.size === 0) continue;
      let bestOwner = -1;
      let bestScore = Number.POSITIVE_INFINITY;
      for (const [cand, touchCount] of candCounts.entries()) {
        let phantoms = 0;
        for (const m of nbrs) {
          const mo = owner[m];
          if (mo >= 0 && mo !== cand && !allowedAdj[cand].has(mo)) phantoms++;
        }
        const seaPref =
          nodes.provinces[pidList[cand]].type === 'SEA' ? -0.4 : 0;
        const score = phantoms * 100 - touchCount + seaPref;
        if (score < bestScore) {
          bestScore = score;
          bestOwner = cand;
        }
      }
      if (bestOwner >= 0) {
        owner[cid] = bestOwner;
        unclaimedQueue.splice(k, 1);
        progressed = true;
      }
    }
    if (!progressed) break;
  }

  const nodeTypes = pidList.map((pid) => nodes.provinces[pid].type);
  convergeTopology(mesh, owner, null, allowedAdj, nodeTypes, seedCells, 10);

  // 5. Topology-safe cellular majority smoothing (keeps 1-component contiguity & canonical contacts)
  const seedSet = new Set<number>(Array.from(seedCells));
  const contactCount = new Map<string, number>();
  const contactKey = (a: number, b: number) =>
    a < b ? `${a}|${b}` : `${b}|${a}`;
  for (const cell of mesh.cells) {
    const oa = owner[cell.id];
    if (oa < 0) continue;
    for (const nid of cell.neighbors) {
      if (nid <= cell.id) continue;
      const ob = owner[nid];
      if (ob >= 0 && ob !== oa) {
        const k = contactKey(oa, ob);
        contactCount.set(k, (contactCount.get(k) ?? 0) + 1);
      }
    }
  }

  for (let pass = 0; pass < 2; pass++) {
    for (const cell of mesh.cells) {
      const pIdx = owner[cell.id];
      if (pIdx < 0 || seedSet.has(cell.id)) continue;
      const counts = new Map<number, number>();
      let ownCount = 0;
      for (const nid of cell.neighbors) {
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
      if (!canClaimStrictly(mesh, owner, allowedAdj, topOwner, cell.id))
        continue;
      if (!isLocalSimplePoint(mesh, owner, cell.id, pIdx)) continue;

      // Ensure losing `cell` does not break the last contact between `pIdx` and a canonical neighbor
      let wouldBreakContact = false;
      const deltaContacts = new Map<string, number>();
      for (const nid of cell.neighbors) {
        const no = owner[nid];
        if (no < 0) continue;
        if (no !== pIdx && allowedAdj[pIdx].has(no)) {
          const k = contactKey(pIdx, no);
          deltaContacts.set(k, (deltaContacts.get(k) ?? 0) - 1);
        }
      }
      for (const [k, delta] of deltaContacts.entries()) {
        if ((contactCount.get(k) ?? 0) + delta < 1) {
          wouldBreakContact = true;
          break;
        }
      }
      if (wouldBreakContact) continue;

      for (const nid of cell.neighbors) {
        const no = owner[nid];
        if (no < 0) continue;
        if (no !== pIdx) {
          const k = contactKey(pIdx, no);
          contactCount.set(k, (contactCount.get(k) ?? 0) - 1);
        }
        if (no !== topOwner) {
          const k = contactKey(topOwner, no);
          contactCount.set(k, (contactCount.get(k) ?? 0) + 1);
        }
      }
      owner[cell.id] = topOwner;
    }
  }

  let unclaimedCells = 0;
  for (let i = 0; i < nCells; i++) {
    if (owner[i] < 0) unclaimedCells++;
  }

  const multiCells = extractProvinceMultiPolygons(
    mesh,
    owner,
    pidList,
    nodes,
    options,
    nodePositions,
  );
  const cells = new Map<string, Point[]>();
  for (const [pid, rings] of multiCells.entries()) {
    if (rings.length > 0) cells.set(pid, rings[0]);
  }

  return {
    cells,
    multiCells,
    meshCells: nCells,
    unclaimedCells,
  };
}
