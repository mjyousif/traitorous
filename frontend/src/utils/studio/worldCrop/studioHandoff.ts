import type { ProvinceType } from '../../../types/diplomacy';
import type { NodeLayer, Point, ProvinceNodeDef } from '../../../types/mapPack';
import { synthesizeBordersForDraft } from '../borderPipeline';
import { RESERVED_DATC_KEYWORDS } from '../datcKeywords';
import { defaultEdgeModeFor } from '../planarGraph';
import type { StudioDraft, StudioEdge } from '../studioTypes';
import {
  createTerrainMask,
  paintTerrainStroke,
  type TerrainMaskGrid,
} from '../terrainMask';
import { classifyPointInLandMask } from './silhouetteGeometry';
import type {
  CroppedSilhouette,
  SilhouetteEdge,
  SilhouetteNode,
} from './types';

const DATC_PREFIXES = 'PQRSTUVWXYZABCDEFGHIJKLMNO';

function isValidDatcCode(code: string): boolean {
  return /^[A-Z0-9]{3}$/.test(code) && !RESERVED_DATC_KEYWORDS.has(code);
}

/**
 * Normalize an arbitrary prototype node ID into a unique 3-character DATC-safe
 * province code (`^[A-Z0-9]{3}$`), avoiding `RESERVED_DATC_KEYWORDS` and collisions.
 */
export function toDatcProvinceId(rawId: string, used: Set<string>): string {
  const cleaned = rawId.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (isValidDatcCode(cleaned) && !used.has(cleaned)) {
    used.add(cleaned);
    return cleaned;
  }

  for (const prefix of DATC_PREFIXES) {
    for (let i = 1; i <= 99; i++) {
      const candidate = `${prefix}${String(i).padStart(2, '0')}`;
      if (!RESERVED_DATC_KEYWORDS.has(candidate) && !used.has(candidate)) {
        used.add(candidate);
        return candidate;
      }
    }
  }

  // Exhaustive fallback across 36^3 unlikely to ever trigger for playable maps.
  for (let i = 100; i <= 999; i++) {
    const candidate = String(i);
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  throw new Error('Exhausted DATC province code space.');
}

/**
 * Rasterize clipped Natural Earth land polygons (and optional impassable node zones)
 * into Studio's `TerrainMaskGrid` (`0` = sea, `1` = land, `2` = impassable).
 */
export function rasterizeLandMaskToTerrainGrid(
  silhouette: CroppedSilhouette,
  nodes: SilhouetteNode[],
  gridW = 240,
): TerrainMaskGrid {
  let grid = createTerrainMask(silhouette.viewBox, 0, gridW);
  const { width, height, viewBox, data } = grid;
  const stepX = viewBox.width / width;
  const stepY = viewBox.height / height;

  for (let gy = 0; gy < height; gy++) {
    const py = viewBox.y + (gy + 0.5) * stepY;
    const rowOffset = gy * width;
    for (let gx = 0; gx < width; gx++) {
      const px = viewBox.x + (gx + 0.5) * stepX;
      if (
        classifyPointInLandMask({ x: px, y: py }, silhouette.landPolygons) ===
        'land'
      ) {
        data[rowOffset + gx] = 1;
      }
    }
  }

  // Mark user-designated impassable nodes so Mode C carves impassable barriers.
  for (const node of nodes) {
    if (node.type === 'impassable') {
      const pt: Point = { x: node.x, y: node.y };
      grid = paintTerrainStroke(grid, pt, pt, 28, 2);
    }
  }

  return grid;
}

export interface StudioHandoffResult {
  draft: StudioDraft;
  terrainMask: TerrainMaskGrid;
  summary: string;
}

function addUnique(list: string[], value: string) {
  if (!list.includes(value)) list.push(value);
}

/**
 * Convert a World Crop silhouette, nodes, and edges into a valid `StudioDraft`
 * with DATC-safe 3-letter IDs, auto-promoted `COAST` provinces, symmetric
 * adjacencies, and Mode C (`mask-edge-locked`) coastline-hugging organic borders.
 */
export function buildStudioHandoffDraft(
  prev: StudioDraft,
  silhouette: CroppedSilhouette,
  nodes: SilhouetteNode[],
  edges: SilhouetteEdge[],
): StudioHandoffResult {
  const usedIds = new Set<string>();
  const idMap = new Map<string, string>();
  const nodeByRawId = new Map<string, SilhouetteNode>();

  for (const node of nodes) {
    nodeByRawId.set(node.id, node);
    idMap.set(node.id, toDatcProvinceId(node.id, usedIds));
  }

  const adjacentToSea = new Set<string>();
  for (const [rawA, rawB] of edges) {
    const a = nodeByRawId.get(rawA);
    const b = nodeByRawId.get(rawB);
    if (!a || !b) continue;
    if (a.type === 'sea' && b.type === 'land') adjacentToSea.add(rawB);
    if (b.type === 'sea' && a.type === 'land') adjacentToSea.add(rawA);
  }

  const provinces: Record<string, ProvinceNodeDef> = {};
  const nodePositions: Record<string, Point> = {};

  for (const node of nodes) {
    const pid = idMap.get(node.id)!;
    let provType: ProvinceType;
    if (node.type === 'sea') {
      provType = 'SEA';
    } else if (node.type === 'impassable') {
      provType = 'IMPASSABLE';
    } else {
      provType = adjacentToSea.has(node.id) ? 'COAST' : 'LAND';
    }
    const isSupplyCenter =
      provType !== 'SEA' &&
      provType !== 'IMPASSABLE' &&
      Boolean(node.is_supply_center);

    provinces[pid] = {
      id: pid,
      name: node.id,
      type: provType,
      isSupplyCenter,
      homePower: null,
      coasts: [],
      armyAdj: [],
      fleetAdj:
        provType === 'LAND' || provType === 'IMPASSABLE' ? {} : { '': [] },
    };
    nodePositions[pid] = { x: Math.round(node.x), y: Math.round(node.y) };
  }

  const studioEdges: StudioEdge[] = [];
  const seenEdges = new Set<string>();
  for (const [rawA, rawB] of edges) {
    const aId = idMap.get(rawA);
    const bId = idMap.get(rawB);
    if (!aId || !bId || aId === bId) continue;
    const key = aId < bId ? `${aId}|${bId}` : `${bId}|${aId}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);

    const aProv = provinces[aId];
    const bProv = provinces[bId];
    const mode = defaultEdgeModeFor(aProv, bProv);
    if (!mode) continue;

    studioEdges.push({
      id: `e_${aId}_${bId}`,
      from: aId,
      to: bId,
      mode,
    });

    if (mode === 'army' || mode === 'both') {
      addUnique(aProv.armyAdj, bId);
      addUnique(bProv.armyAdj, aId);
    }
    if (mode === 'fleet' || mode === 'both') {
      if (!aProv.fleetAdj['']) aProv.fleetAdj[''] = [];
      if (!bProv.fleetAdj['']) bProv.fleetAdj[''] = [];
      addUnique(aProv.fleetAdj[''], bId);
      addUnique(bProv.fleetAdj[''], aId);
    }
  }

  const nextNodes: NodeLayer = {
    powers: prev.nodes.powers,
    provinces,
    startingUnits: [],
  };

  const baseDraft: StudioDraft = {
    ...prev,
    manifest: {
      ...prev.manifest,
      viewBox: silhouette.viewBox,
    },
    nodes: nextNodes,
    geometry: { provinces: {}, impassableShapes: [] },
    style: {
      ...prev.style,
      provinces: {},
    },
    openings: { openings: [] },
    nodePositions,
    edges: studioEdges,
  };

  const terrainMask = rasterizeLandMaskToTerrainGrid(silhouette, nodes);
  const synthesized = synthesizeBordersForDraft(
    baseDraft,
    {
      workflowMode: 'mask-edge-locked',
      style: 'organic',
      smoothing: 0.45,
      organicJitter: 0.35,
      seed: 42,
      autoPlaceAnchors: true,
    },
    terrainMask,
  );

  const nextDraft: StudioDraft = {
    ...baseDraft,
    geometry: synthesized.geometry,
    style: {
      ...baseDraft.style,
      provinces: synthesized.provinceStyles,
    },
  };

  return {
    draft: nextDraft,
    terrainMask,
    summary: `Imported ${nodes.length} nodes & ${studioEdges.length} edges. ${synthesized.summary}`,
  };
}
