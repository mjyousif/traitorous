import type { MapViewBox, NodeLayer, Point } from '../../types/mapPack';
import { buildFineMesh } from './fineMesh';
import { cleanupMaskedComponents, openPinchedStraits } from './maskedCleanup';
import {
  extractDecorativeImpassable,
  fillTrappedPockets,
  floodDomain,
  seedCorridorsForDomain,
  targetDomainFor,
} from './maskedDomains';
import { reserveShorelineLandings, seedLandBeachheads } from './maskedLandings';
import { buildCoastalNearestLand, repairAndSmoothMasked } from './maskedRepair';
import { extractProvinceMultiPolygons } from './organicBoundaryMerge';
import { computeDensityMetrics, computePhysicalFields } from './organicField';
import { edgesFromNodeLayer } from './planarGraph';
import type { BorderGenOptions, StudioEdge } from './studioTypes';
import { convergeTopology } from './topologyRepair';

export type TerrainMaskClass = 0 | 1 | 2 | 3; // 0 = SEA, 1 = LAND, 2 = IMPASSABLE, 3 = VOID

export interface MaskedSubdivideResult {
  cells: Map<string, Point[]>;
  multiCells: Map<string, Point[][]>;
  decorativeImpassablePolys: Point[][];
  meshCells: number;
  unclaimedLandCells: number;
  unclaimedSeaCells: number;
}

/**
 * Geography-First Subdivider supporting both Mode B (Silhouette + Dots Only, 0 edges)
 * and Mode C (Hybrid: Silhouette + Strict Cross-Domain Edge Enforcement & Contact Repair).
 */
export function buildMaskedBorderCells(
  nodes: NodeLayer,
  nodePositions: Record<string, Point>,
  viewBox: MapViewBox,
  options: BorderGenOptions,
  sampleTerrainMask: (pt: Point) => TerrainMaskClass,
  studioEdges?: StudioEdge[],
): MaskedSubdivideResult {
  const pidList = Object.keys(nodes.provinces).filter((id) =>
    Boolean(nodePositions[id]),
  );
  const pidToIdx = new Map<string, number>();
  pidList.forEach((pid, idx) => pidToIdx.set(pid, idx));
  const nodeTypes = pidList.map((pid) => nodes.provinces[pid].type);

  const targetCells = studioEdges
    ? Math.max(2800, Math.min(10500, pidList.length * 135))
    : Math.max(2400, Math.min(4800, pidList.length * 60));
  const mesh = buildFineMesh(viewBox, options.seed, targetCells);
  const nCells = mesh.cells.length;
  const mask = new Uint8Array(nCells);
  for (let i = 0; i < nCells; i++) {
    mask[i] = sampleTerrainMask(mesh.cells[i].center);
  }

  const densityEdges = studioEdges
    ? studioEdges
    : edgesFromNodeLayer({
        ...nodes,
        provinces: Object.fromEntries(
          pidList.map((k) => [
            k,
            { ...nodes.provinces[k], armyAdj: [], fleetAdj: {} },
          ]),
        ),
      });
  const { localSpacing, medianSpacing, weight } = computeDensityMetrics(
    nodes,
    nodePositions,
    densityEdges,
  );
  const { ridge } = computePhysicalFields(
    mesh,
    nodes,
    nodePositions,
    localSpacing,
    medianSpacing,
    options,
  );

  let allowedAdj: Set<number>[] | null = null;
  const seaEdges: { a: number; b: number; dist: number }[] = [];
  const landEdges: { a: number; b: number; dist: number }[] = [];
  const coastSeaPairs: { landIdx: number; seaIdx: number }[] = [];
  if (studioEdges) {
    allowedAdj = Array.from(
      { length: pidList.length },
      () => new Set<number>(),
    );
    const seen = new Set<string>();
    const seenCoastSea = new Set<string>();
    for (const e of studioEdges) {
      const a = pidToIdx.get(e.from);
      const b = pidToIdx.get(e.to);
      if (a === undefined || b === undefined || a === b) continue;
      allowedAdj[a].add(b);
      allowedAdj[b].add(a);
      const da = targetDomainFor(nodeTypes[a]);
      const db = targetDomainFor(nodeTypes[b]);
      if (da !== db) {
        if ((da === 0 && db === 1) || (da === 1 && db === 0)) {
          const landIdx = da === 1 ? a : b;
          const seaIdx = da === 0 ? a : b;
          const ck = `${landIdx}|${seaIdx}`;
          if (!seenCoastSea.has(ck)) {
            seenCoastSea.add(ck);
            coastSeaPairs.push({ landIdx, seaIdx });
          }
        }
        continue;
      }
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const pa = nodePositions[pidList[a]];
      const pb = nodePositions[pidList[b]];
      const entry = { a, b, dist: Math.hypot(pa.x - pb.x, pa.y - pb.y) };
      if (da === 0) seaEdges.push(entry);
      else landEdges.push(entry);
    }
  }

  const owner = new Int16Array(nCells).fill(-1);
  const seedCells = new Int32Array(pidList.length).fill(-1);
  const bestCost = new Float32Array(nCells).fill(Number.POSITIVE_INFINITY);

  for (let i = 0; i < pidList.length; i++) {
    const pt = nodePositions[pidList[i]];
    const dom = targetDomainFor(nodeTypes[i]);
    let cid = mesh.findNearestCell(pt);
    if (mask[cid] !== dom || owner[cid] >= 0) {
      let bestId = -1;
      let bestD = Number.POSITIVE_INFINITY;
      for (const c of mesh.cells) {
        if (owner[c.id] >= 0 || mask[c.id] !== dom) continue;
        const d = Math.hypot(c.center.x - pt.x, c.center.y - pt.y);
        if (d < bestD) {
          bestD = d;
          bestId = c.id;
        }
      }
      if (bestId >= 0 && bestD <= mesh.pitch * 3.5) cid = bestId;
      else if (owner[cid] < 0) mask[cid] = dom;
    }
    seedCells[i] = cid;
    owner[cid] = i;
    bestCost[cid] = 0;
  }

  const meander = options.inlandMeander ?? 0.35;
  const corridorCells: { cid: number; pIdx: number }[] = [];

  if (allowedAdj) {
    openPinchedStraits(
      mesh,
      mask,
      seedCells,
      nodeTypes,
      nodePositions,
      pidList,
      allowedAdj,
      sampleTerrainMask,
    );
    const coastalNearestLand = buildCoastalNearestLand(
      mesh,
      mask,
      pidList,
      nodes,
      nodePositions,
    );
    const landings = reserveShorelineLandings(
      mesh,
      owner,
      bestCost,
      mask,
      seedCells,
      corridorCells,
      coastSeaPairs,
      pidList,
      nodeTypes,
      nodePositions,
      ridge,
      allowedAdj,
      medianSpacing,
    );
    seedCorridorsForDomain(
      mesh,
      owner,
      bestCost,
      mask,
      seedCells,
      corridorCells,
      seaEdges,
      pidList,
      nodeTypes,
      nodePositions,
      weight,
      ridge,
      allowedAdj,
      medianSpacing,
    );
    floodDomain(
      mesh,
      owner,
      bestCost,
      mask,
      seedCells,
      corridorCells,
      pidList,
      nodeTypes,
      weight,
      ridge,
      allowedAdj,
      coastalNearestLand,
      0,
      meander,
    );
    fillTrappedPockets(
      mesh,
      owner,
      mask,
      allowedAdj,
      nodeTypes,
      coastalNearestLand,
      [0],
    );

    seedLandBeachheads(
      mesh,
      owner,
      bestCost,
      mask,
      seedCells,
      corridorCells,
      landings,
      pidList,
      nodeTypes,
      nodePositions,
      ridge,
      allowedAdj,
      medianSpacing,
    );
    seedCorridorsForDomain(
      mesh,
      owner,
      bestCost,
      mask,
      seedCells,
      corridorCells,
      landEdges,
      pidList,
      nodeTypes,
      nodePositions,
      weight,
      ridge,
      allowedAdj,
      medianSpacing,
    );
    floodDomain(
      mesh,
      owner,
      bestCost,
      mask,
      seedCells,
      corridorCells,
      pidList,
      nodeTypes,
      weight,
      ridge,
      allowedAdj,
      null,
      1,
      meander,
    );
    floodDomain(
      mesh,
      owner,
      bestCost,
      mask,
      seedCells,
      corridorCells,
      pidList,
      nodeTypes,
      weight,
      ridge,
      allowedAdj,
      null,
      2,
      meander,
    );
    fillTrappedPockets(mesh, owner, mask, allowedAdj, nodeTypes, null, [1, 2]);
  } else {
    floodDomain(
      mesh,
      owner,
      bestCost,
      mask,
      seedCells,
      corridorCells,
      pidList,
      nodeTypes,
      weight,
      ridge,
      null,
      null,
      null,
      meander,
    );
    fillTrappedPockets(mesh, owner, mask, null, nodeTypes, null, [0, 1]);
  }

  repairAndSmoothMasked(mesh, owner, mask, allowedAdj, nodeTypes, seedCells);
  cleanupMaskedComponents(
    mesh,
    owner,
    mask,
    seedCells,
    nodeTypes,
    nodePositions,
    pidList,
    allowedAdj,
    medianSpacing,
  );
  if (allowedAdj) {
    convergeTopology(mesh, owner, mask, allowedAdj, nodeTypes, seedCells, 4);
    cleanupMaskedComponents(
      mesh,
      owner,
      mask,
      seedCells,
      nodeTypes,
      nodePositions,
      pidList,
      allowedAdj,
      medianSpacing,
    );
  }

  let unclaimedLandCells = 0;
  let unclaimedSeaCells = 0;
  for (let i = 0; i < nCells; i++) {
    if (owner[i] >= 0) continue;
    if (mask[i] === 1) unclaimedLandCells++;
    else if (mask[i] === 0) unclaimedSeaCells++;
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
    decorativeImpassablePolys: extractDecorativeImpassable(
      mesh,
      mask,
      owner,
      nodes,
      options,
    ),
    meshCells: nCells,
    unclaimedLandCells,
    unclaimedSeaCells,
  };
}
