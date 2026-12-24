import type { ProvinceType } from '../../../types/diplomacy';
import type { NodeLayer, Point, ProvinceNodeDef } from '../../../types/mapPack';
import {
  isDatcCaseSafeProvinceId,
  RESERVED_DATC_KEYWORDS,
} from '../datcKeywords';
import { defaultEdgeModeFor, syncNodeLayerFromEdges } from '../planarGraph';
import { generateStudioEdgesForDraft } from '../studioAutoEdges';
import {
  DEFAULT_STUDIO_THEME,
  DEFAULT_STUDIO_TYPOGRAPHY,
  type StudioDraft,
  type StudioEdge,
} from '../studioTypes';
import {
  createTerrainMask,
  paintTerrainStroke,
  type TerrainMaskGrid,
} from '../terrainMask';
import { buildLockedSilhouetteBorders } from './lockedSilhouetteBorders';
import { classifyPointInLandMask } from './silhouetteGeometry';
import {
  type CroppedSilhouette,
  REGION_PRESETS,
  type SilhouetteEdge,
  type SilhouetteNode,
} from './types';

const DATC_PREFIXES = 'PQRSTUVWXYZABCDEFGHIJKLMNO';

function isValidDatcCode(code: string): boolean {
  return isDatcCaseSafeProvinceId(code) && !RESERVED_DATC_KEYWORDS.has(code);
}

/**
 * Normalize an arbitrary prototype node ID into a unique 3-character DATC-safe
 * province code (`^[A-Z0-9]{3}$` with at least two consecutive letters),
 * avoiding `RESERVED_DATC_KEYWORDS`, `str.istitle()` traps, and collisions.
 */
export function toDatcProvinceId(rawId: string, used: Set<string>): string {
  const cleaned = rawId.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (isValidDatcCode(cleaned) && !used.has(cleaned)) {
    used.add(cleaned);
    return cleaned;
  }

  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const prefix of DATC_PREFIXES) {
    for (let i = 0; i < 26 * 26; i++) {
      const candidate = `${prefix}${letters[Math.floor(i / 26)]}${letters[i % 26]}`;
      if (!RESERVED_DATC_KEYWORDS.has(candidate) && !used.has(candidate)) {
        used.add(candidate);
        return candidate;
      }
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
 * with a fresh unique ID, DATC-safe 3-letter codes, auto-promoted `COAST`
 * provinces, symmetric adjacencies, and locked-silhouette Weighted Fast
 * Marching (Eikonal) borders respecting Natural Earth coastlines and geography.
 */
function makeDraftId(presetSlug: string): string {
  const safeSlug = presetSlug
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const suffix =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${safeSlug || 'world_crop'}_${suffix}`.replace(/[^a-z0-9_]/g, '');
}

const NEUTRAL_STARTER_POWERS = [
  { id: 'ALPHA', name: 'Alpha', shortName: 'Alpha', adjective: 'Alphan' },
  { id: 'OMEGA', name: 'Omega', shortName: 'Omega', adjective: 'Omegan' },
];

const NEUTRAL_POWER_STYLES = {
  ALPHA: {
    color: '#2563eb',
    fillColor: '#60a5fa',
    borderColor: '#1d4ed8',
    lightBg: 'rgba(37, 99, 235, 0.16)',
  },
  OMEGA: {
    color: '#dc2626',
    fillColor: '#f87171',
    borderColor: '#b91c1c',
    lightBg: 'rgba(220, 38, 38, 0.16)',
  },
};

export function buildStudioHandoffDraft(
  prev: StudioDraft,
  silhouette: CroppedSilhouette,
  nodes: SilhouetteNode[],
  edges: SilhouetteEdge[] = [],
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

  const replaceAegeanPowers = prev.manifest.id.startsWith('aegean');
  const nextNodes: NodeLayer = {
    powers: replaceAegeanPowers ? NEUTRAL_STARTER_POWERS : prev.nodes.powers,
    provinces,
    startingUnits: [],
  };
  const nextPowerStyles = replaceAegeanPowers
    ? NEUTRAL_POWER_STYLES
    : Object.fromEntries(
        Object.entries(prev.style.powers).map(([pid, pStyle]) => {
          const { flag: _removedFlag, ...rest } = pStyle;
          return [pid, rest];
        }),
      );

  const referenceLines = [
    ...silhouette.borderLines,
    ...silhouette.admin1Lines,
    ...silhouette.riverLines,
  ];
  const lockedSilhouette = {
    landPolygons: silhouette.landPolygons,
    referenceLines,
    borderLines: silhouette.borderLines,
    admin1Lines: silhouette.admin1Lines,
    riverLines: silhouette.riverLines,
    impassableHints: silhouette.impassableHints,
  };

  const matchedPreset = REGION_PRESETS.find(
    (p) =>
      p.bbox.minLon === silhouette.bbox.minLon &&
      p.bbox.minLat === silhouette.bbox.minLat &&
      p.bbox.maxLon === silhouette.bbox.maxLon &&
      p.bbox.maxLat === silhouette.bbox.maxLat,
  );
  const draftName = matchedPreset
    ? `${matchedPreset.label} (World Crop)`
    : 'Custom Region (World Crop)';
  const scCount = Object.values(provinces).filter(
    (p) => p.isSupplyCenter,
  ).length;

  const baseDraft: StudioDraft = {
    manifest: {
      schemaVersion: 1,
      id: makeDraftId(matchedPreset?.id ?? 'world_crop'),
      version: '1.0.0',
      name: draftName,
      viewBox: silhouette.viewBox,
      victoryCenters: Math.max(2, Math.floor(scCount / 2) + 1),
      startSeason: 'Spring',
      startYear: 1901,
      layers: {
        nodes: 'nodes.json',
        geometry: 'geometry.json',
        style: 'style.json',
        art: {},
      },
    },
    nodes: nextNodes,
    geometry: { provinces: {}, impassableShapes: [] },
    style: {
      theme: { ...DEFAULT_STUDIO_THEME },
      typography: { ...DEFAULT_STUDIO_TYPOGRAPHY },
      powers: nextPowerStyles,
      provinces: {},
      coastTags: [],
    },
    openings: { openings: [] },
    nodePositions,
    edges: studioEdges,
    lockedSilhouette,
    meta: {
      authorId: prev.meta.authorId,
      isPublic: false,
      isBundled: false,
      updatedAt: null,
      rulesLocked: false,
    },
    isNewUnsaved: true,
  };

  const terrainMask = rasterizeLandMaskToTerrainGrid(silhouette, nodes);
  const lockedNodes = nodes.map((n) => ({
    id: idMap.get(n.id)!,
    x: Math.round(n.x),
    y: Math.round(n.y),
    type: n.type,
    isSupplyCenter: n.type === 'land' && Boolean(n.is_supply_center),
  }));
  const vectorGeom = buildLockedSilhouetteBorders(
    silhouette.viewBox,
    lockedSilhouette,
    lockedNodes,
    baseDraft.style.provinces,
    {
      workflowMode: 'mask-edge-locked',
      style: 'organic',
      smoothing: 0,
      inlandMeander: 0,
      organicJitter: 0,
      seed: 42,
      autoPlaceAnchors: true,
      borderRespect: 0.75,
      terrainFriction: 0.75,
      edgePull: 0.55,
      borderSmoothing: 3,
    },
    studioEdges,
    nodePositions,
  );

  let nextDraft: StudioDraft = {
    ...baseDraft,
    geometry: vectorGeom.geometry,
    style: {
      ...baseDraft.style,
      provinces: vectorGeom.provinceStyles,
    },
  };

  if (edges.length === 0) {
    const auto = generateStudioEdgesForDraft(nextDraft);
    const syncedProvinces = syncNodeLayerFromEdges(
      nextDraft.nodes.provinces,
      auto.edges,
    );
    nextDraft = {
      ...nextDraft,
      edges: auto.edges,
      nodes: {
        ...nextDraft.nodes,
        provinces: syncedProvinces,
      },
    };
  }

  const polyCount = Object.keys(vectorGeom.geometry.provinces).length;
  return {
    draft: nextDraft,
    terrainMask,
    summary: `Imported ${nodes.length} nodes, ${polyCount} exact vector silhouette provinces, and ${nextDraft.edges.length} border-derived edges.`,
  };
}
