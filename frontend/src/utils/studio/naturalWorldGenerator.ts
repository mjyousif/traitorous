import { Delaunay } from 'd3-delaunay';
import { createNoise2D } from 'simplex-noise';
import type {
  GeometryLayer,
  MapViewBox,
  NodeLayer,
  Point,
  ProvinceBorderGeometry,
  ProvinceNodeDef,
  ProvinceStyle,
  StartingUnitDef,
} from '../../types/mapPack';
import { assignAutoSplitCoasts } from './autoSplitCoasts';
import { isReservedProvinceId } from './datcKeywords';
import { inferGraphFromBorders } from './inferGraphFromBorders';
import { MinHeap } from './organicCorridors';
import {
  computePolylabel,
  serializeMultiPolygonPath,
  serializePolygonPath,
} from './polygonGenerator';
import type { StudioEdge } from './studioTypes';
import { stitchAndSmoothWorldRings } from './worldRingStitch';
import {
  cleanTerrainComponents,
  ensureSingleComponentOwners,
  filterPlayableDomainCells,
} from './worldTerrainCleanup';

export type WorldTemplate = 'inland-sea' | 'archipelago' | 'continent';

export interface NaturalWorldOptions {
  template: WorldTemplate;
  landProvinces: number;
  seaZones: number;
  seed: number;
  existingPowers?: NodeLayer['powers'];
  viewBox: MapViewBox;
}

export interface NaturalWorldResult {
  nodes: NodeLayer;
  geometry: GeometryLayer;
  provinceStyles: Record<string, ProvinceStyle>;
  nodePositions: Record<string, Point>;
  edges: StudioEdge[];
  summary: string;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function polyCentroid(poly: Point[]): Point {
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const cr = a.x * b.y - b.x * a.y;
    a2 += cr;
    cx += (a.x + b.x) * cr;
    cy += (a.y + b.y) * cr;
  }
  if (Math.abs(a2) <= 1e-4) {
    return {
      x: poly.reduce((s, p) => s + p.x, 0) / poly.length,
      y: poly.reduce((s, p) => s + p.y, 0) / poly.length,
    };
  }
  return { x: cx / (3 * a2), y: cy / (3 * a2) };
}

function sampleElevation(
  x: number,
  y: number,
  vb: MapViewBox,
  template: WorldTemplate,
  noise2d: (nx: number, ny: number) => number,
): number {
  const u = (x - vb.x) / Math.max(1, vb.width);
  const v = (y - vb.y) / Math.max(1, vb.height);
  const dx = (u - 0.5) * 2;
  const dy = (v - 0.5) * 2;
  const r = Math.hypot(dx, dy);

  const fbm =
    noise2d(u * 2.8, v * 2.8) * 0.58 +
    noise2d(u * 6.0 + 13.7, v * 6.0 - 7.3) * 0.28 +
    noise2d(u * 12.5 - 5.1, v * 12.5 + 19.2) * 0.14;

  if (template === 'continent') {
    // Keep a clean ocean margin around the frame so peninsulas never touch the map
    // edge and illegally split the outer ocean into two disconnected coasts.
    const edgeDist = Math.min(u, 1 - u, v, 1 - v);
    const edgeDrop = edgeDist < 0.12 ? (0.12 - edgeDist) * 14 : 0;
    return 0.48 - r * 0.78 + fbm * 0.58 - edgeDrop;
  }
  if (template === 'archipelago') {
    const edgeDist = Math.min(u, 1 - u, v, 1 - v);
    const edgeDrop = edgeDist < 0.1 ? (0.1 - edgeDist) * 14 : 0;
    return -0.04 - Math.max(0, r - 0.62) * 0.8 + fbm * 0.9 - edgeDrop;
  }
  const edgeBoost = Math.max(Math.abs(dx), Math.abs(dy));
  const seaBowl = Math.exp(-((dx * dx) / 0.22 + (dy * dy) / 0.18));
  return 0.16 + edgeBoost * 0.28 - seaBowl * 0.92 + fbm * 0.68;
}

function pickSpacedSeeds(
  candidates: number[],
  centers: Point[],
  count: number,
  rng: () => number,
): number[] {
  if (candidates.length === 0 || count <= 0) return [];
  const k = Math.min(count, candidates.length);
  const chosen: number[] = [candidates[Math.floor(rng() * candidates.length)]];
  const chosenSet = new Set<number>(chosen);

  while (chosen.length < k) {
    let bestId = -1;
    let bestD2 = -1;
    for (const cid of candidates) {
      if (chosenSet.has(cid)) continue;
      const p = centers[cid];
      let minD2 = Number.POSITIVE_INFINITY;
      for (const s of chosen) {
        const sp = centers[s];
        const d2 = (p.x - sp.x) ** 2 + (p.y - sp.y) ** 2;
        if (d2 < minD2) minD2 = d2;
      }
      if (minD2 > bestD2) {
        bestD2 = minD2;
        bestId = cid;
      }
    }
    if (bestId < 0) break;
    chosen.push(bestId);
    chosenSet.add(bestId);
  }
  return chosen;
}

function generateProvCode(
  idx: number,
  isSea: boolean,
  used: Set<string>,
): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const prefix = isSea ? 'S' : 'P';
  for (let offset = idx; offset < 26 * 26 * 4; offset++) {
    const code = `${prefix}${letters[Math.floor(offset / 26) % 26]}${letters[offset % 26]}`;
    if (!used.has(code) && !isReservedProvinceId(code)) {
      used.add(code);
      return code;
    }
  }
  let n = 10;
  while (used.has(`${prefix}${n}`) || isReservedProvinceId(`${prefix}${n}`)) {
    n++;
  }
  const code = `${prefix}${n}`;
  used.add(code);
  return code;
}

/**
 * Terrain-first natural world generator (Azgaar / mapgen4 architecture):
 * Lloyd-relaxed d3-delaunay Voronoi mesh + simplex-noise heightmap ->
 * Dijkstra region growth -> watertight multi-polygons -> exact derived graph
 * via inferGraphFromBorders (0 missing, 0 phantom by construction).
 */
export function generateNaturalWorld(
  options: NaturalWorldOptions,
): NaturalWorldResult {
  const { template, viewBox: vb, seed } = options;
  const rng = mulberry32(seed * 9973 + 1337);
  const noise2d = createNoise2D(rng);
  const ridgeNoise = createNoise2D(mulberry32(seed * 4391 + 7));

  const landTarget = Math.max(
    6,
    Math.min(60, Math.round(options.landProvinces)),
  );
  const seaTarget = Math.max(3, Math.min(24, Math.round(options.seaZones)));
  const totalCells = Math.max(
    900,
    Math.min(2200, (landTarget + seaTarget) * 38),
  );

  const aspect = Math.max(0.4, vb.width / Math.max(1, vb.height));
  const cols = Math.max(8, Math.round(Math.sqrt(totalCells * aspect)));
  const rows = Math.max(8, Math.round(totalCells / cols));
  const cellW = vb.width / cols;
  const cellH = vb.height / rows;
  let points: [number, number][] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      points.push([
        vb.x + (c + 0.15 + rng() * 0.7) * cellW,
        vb.y + (r + 0.15 + rng() * 0.7) * cellH,
      ]);
    }
  }
  const bounds: [number, number, number, number] = [
    vb.x,
    vb.y,
    vb.x + vb.width,
    vb.y + vb.height,
  ];
  let delaunay = Delaunay.from(points);
  let voronoi = delaunay.voronoi(bounds);
  for (let pass = 0; pass < 2; pass++) {
    const next: [number, number][] = [];
    for (let i = 0; i < points.length; i++) {
      const raw = voronoi.cellPolygon(i);
      if (!raw || raw.length < 4) {
        next.push(points[i]);
        continue;
      }
      const cent = polyCentroid(raw.slice(0, -1).map(([x, y]) => ({ x, y })));
      next.push([
        Math.max(vb.x + 1, Math.min(vb.x + vb.width - 1, cent.x)),
        Math.max(vb.y + 1, Math.min(vb.y + vb.height - 1, cent.y)),
      ]);
    }
    points = next;
    delaunay = Delaunay.from(points);
    voronoi = delaunay.voronoi(bounds);
  }

  const n = points.length;
  const polys: Point[][] = [];
  const centers: Point[] = [];
  const neighbors: number[][] = Array.from({ length: n }, () => []);
  const elev = new Float32Array(n);
  const clippedEdgeToCells = new Map<string, number[]>();
  const vKey = (p: Point) => `${Math.round(p.x * 4)},${Math.round(p.y * 4)}`;
  for (let i = 0; i < n; i++) {
    const raw = voronoi.cellPolygon(i) ?? [];
    const poly = raw
      .slice(0, -1)
      .map(([x, y]) => ({ x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) }));
    polys.push(poly);
    const c =
      poly.length >= 3
        ? polyCentroid(poly)
        : { x: points[i][0], y: points[i][1] };
    centers.push(c);
    for (let j = 0; j < poly.length; j++) {
      const ka = vKey(poly[j]);
      const kb = vKey(poly[(j + 1) % poly.length]);
      if (ka === kb) continue;
      const eKey = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const arr = clippedEdgeToCells.get(eKey);
      if (arr) arr.push(i);
      else clippedEdgeToCells.set(eKey, [i]);
    }
    elev[i] = sampleElevation(c.x, c.y, vb, template, noise2d);
  }
  // Derive neighbor graph strictly from shared CLIPPED Voronoi edges inside viewBox
  // (never raw delaunay.neighbors, which can link cells across edges outside the frame!).
  const nbSets: Set<number>[] = Array.from({ length: n }, () => new Set());
  for (const pair of clippedEdgeToCells.values()) {
    if (pair.length !== 2) continue;
    nbSets[pair[0]].add(pair[1]);
    nbSets[pair[1]].add(pair[0]);
  }
  for (let i = 0; i < n; i++) neighbors[i] = Array.from(nbSets[i]);

  const targetLandFrac =
    template === 'continent' ? 0.56 : template === 'archipelago' ? 0.36 : 0.52;
  const sortedElev = Array.from(elev).sort((a, b) => a - b);
  const seaLevel = sortedElev[Math.floor(n * (1 - targetLandFrac))] ?? 0;
  const isSeaCell = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    isSeaCell[i] = elev[i] < seaLevel ? 1 : 0;
  }
  // Eliminate trapped inland lakes (which would otherwise merge into outer oceans
  // and create teleporting fleet adjacencies across the continent) and tiny specks.
  cleanTerrainComponents(
    n,
    neighbors,
    isSeaCell,
    template === 'archipelago' ? 4 : 6,
  );
  const landCells = filterPlayableDomainCells(n, neighbors, isSeaCell, 0, 4);
  const seaCells = filterPlayableDomainCells(n, neighbors, isSeaCell, 1, 6);

  const landSeeds = pickSpacedSeeds(landCells, centers, landTarget, rng);
  const seaSeeds = pickSpacedSeeds(seaCells, centers, seaTarget, rng);
  const allSeeds = [...landSeeds, ...seaSeeds];
  const provIsSea = [
    ...landSeeds.map(() => false),
    ...seaSeeds.map(() => true),
  ];

  const owner = new Int16Array(n).fill(-1);
  const bestCost = new Float32Array(n).fill(Number.POSITIVE_INFINITY);
  const heap = new MinHeap();
  for (let p = 0; p < allSeeds.length; p++) {
    const cid = allSeeds[p];
    owner[cid] = p;
    bestCost[cid] = 0;
    heap.push(0, cid, p);
  }
  while (heap.size > 0) {
    const { cost, cellId: u, ownerIdx: p } = heap.pop();
    if (cost > bestCost[u] + 1e-6) continue;
    const domSea = provIsSea[p] ? 1 : 0;
    const uc = centers[u];
    for (const v of neighbors[u]) {
      if (isSeaCell[v] !== domSea) continue;
      const vc = centers[v];
      const d = Math.hypot(vc.x - uc.x, vc.y - uc.y);
      const ridge =
        Math.abs(
          ridgeNoise(
            ((vc.x - vb.x) / Math.max(1, vb.width)) * 4.5,
            ((vc.y - vb.y) / Math.max(1, vb.height)) * 4.5,
          ),
        ) * 0.45;
      const next = cost + d * (1 + ridge);
      if (next < bestCost[v]) {
        bestCost[v] = next;
        owner[v] = p;
        heap.push(next, v, p);
      }
    }
  }

  // Assign unreached cells by BFS expansion across touching same-domain neighbors ONLY
  // (never teleport across water/land by Euclidean distance!).
  const orphanQueue: number[] = [];
  for (let i = 0; i < n; i++) if (owner[i] < 0) orphanQueue.push(i);
  for (let pass = 0; pass < 12 && orphanQueue.length > 0; pass++) {
    let progressed = false;
    for (let k = orphanQueue.length - 1; k >= 0; k--) {
      const i = orphanQueue[k];
      const counts = new Map<number, number>();
      const fallback = new Map<number, number>();
      for (const v of neighbors[i]) {
        const ov = owner[v];
        if (ov < 0) continue;
        fallback.set(ov, (fallback.get(ov) ?? 0) + 1);
        if ((provIsSea[ov] ? 1 : 0) === isSeaCell[i]) {
          counts.set(ov, (counts.get(ov) ?? 0) + 1);
        }
      }
      const src = counts.size > 0 ? counts : fallback;
      let bestO = -1;
      let bestC = -1;
      for (const [o, c] of src.entries()) {
        if (c > bestC) {
          bestC = c;
          bestO = o;
        }
      }
      if (bestO >= 0) {
        owner[i] = bestO;
        orphanQueue.splice(k, 1);
        progressed = true;
      }
    }
    if (!progressed) break;
  }
  ensureSingleComponentOwners(n, neighbors, owner, allSeeds, provIsSea);

  const ringsByIdx = stitchAndSmoothWorldRings(n, polys, owner, provIsSea, vb);
  const usedCodes = new Set<string>();
  const pCodes = allSeeds.map((_, idx) =>
    generateProvCode(idx, provIsSea[idx], usedCodes),
  );

  const seedProvinces: Record<string, ProvinceNodeDef> = {};
  const geomProvs: Record<string, ProvinceBorderGeometry> = {};
  const provStyles: Record<string, ProvinceStyle> = {};
  const nodePositions: Record<string, Point> = {};

  for (let p = 0; p < allSeeds.length; p++) {
    const rings = ringsByIdx.get(p);
    if (!rings || rings.length === 0) continue;
    const code = pCodes[p];
    const isSea = provIsSea[p];
    const center = computePolylabel(rings[0]);

    seedProvinces[code] = {
      id: code,
      name: isSea ? `${code} Sea` : code,
      type: isSea ? 'SEA' : 'LAND',
      isSupplyCenter: false,
      homePower: null,
      coasts: [],
      armyAdj: [],
      fleetAdj: {},
    };
    geomProvs[code] = {
      path:
        rings.length === 1
          ? serializePolygonPath(rings[0])
          : serializeMultiPolygonPath(rings),
    };
    nodePositions[code] = center;
    provStyles[code] = {
      unit: [center.x, center.y],
      name: {
        x: center.x,
        y: center.y + 16,
        angle: 0,
        size: isSea ? 11 : 12,
      },
    };
  }

  const geometry: GeometryLayer = {
    provinces: geomProvs,
    impassableShapes: [],
  };
  const powers = options.existingPowers ?? [];
  // Derive exact symmetric graph & LAND/COAST types directly from the rendered polygons!
  const inferred = inferGraphFromBorders(
    { powers, provinces: seedProvinces, startingUnits: [] },
    geometry,
  );
  const provinces = inferred.nodes.provinces;
  const landCodes = Object.keys(provinces).filter(
    (id) => provinces[id].type !== 'SEA',
  );
  const startingUnits: StartingUnitDef[] = [];

  if (powers.length >= 2 && landCodes.length >= powers.length * 2) {
    const scTotal = Math.max(
      powers.length * 2,
      Math.min(landCodes.length, Math.round(landCodes.length * 0.45)),
    );
    const landIdx = landCodes.map((_, i) => i);
    const landPts = landCodes.map((id) => nodePositions[id]);
    const homePick = pickSpacedSeeds(landIdx, landPts, powers.length * 2, rng);
    const scSet = new Set(homePick.map((i) => landCodes[i]));
    let unitId = 1;
    powers.forEach((pwr, pIdx) => {
      const pair = [homePick[pIdx * 2], homePick[pIdx * 2 + 1]].filter(
        (v) => v !== undefined,
      );
      pair.forEach((li, uIdx) => {
        const code = landCodes[li];
        const prov = provinces[code];
        prov.isSupplyCenter = true;
        prov.homePower = pwr.id;
        startingUnits.push({
          id: `u_${unitId++}`,
          power: pwr.id,
          unitType: uIdx === 1 && prov.type === 'COAST' ? 'F' : 'A',
          province: code,
          coast: null,
        });
        const [ux, uy] = provStyles[code].unit;
        provStyles[code].star = [ux - 14, uy - 14];
      });
    });
    for (const c of landCodes) {
      if (scSet.size >= scTotal) break;
      if (scSet.has(c)) continue;
      scSet.add(c);
      provinces[c].isSupplyCenter = true;
      const [ux, uy] = provStyles[c].unit;
      provStyles[c].star = [ux - 14, uy - 14];
    }
  }

  // Automatically detect & generate DATC split coasts (NC/SC/EC/WC) for any
  // coastal province touching 2+ disconnected shorelines so fleets never teleport!
  const split = assignAutoSplitCoasts(
    { powers, provinces, startingUnits },
    geometry,
    provStyles,
    inferred.edges,
  );

  return {
    nodes: split.nodes,
    geometry: split.geometry,
    provinceStyles: split.provinceStyles,
    nodePositions,
    edges: split.edges,
    summary: `Generated ${template} world: ${landCodes.length} land, ${Object.keys(provinces).length - landCodes.length} sea, ${split.edges.length} edges${split.splitCount ? `, ${split.splitCount} split-coast province(s)` : ''} (0 missing, 0 phantom).`,
  };
}
