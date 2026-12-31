import type { ProvinceType } from '../../../types/diplomacy';
import type {
  MapCropSource,
  Point,
  ProvinceNodeDef,
} from '../../../types/mapPack';
import { regenerateDraftBorders } from '../borderPipeline';
import { createEmptyScratchDraft } from '../emptyTemplate';
import { isProvinceId } from '../mapNaming';
import { syncNodeLayerFromEdges } from '../planarGraph';
import { generateStudioEdgesForDraft } from '../studioAutoEdges';
import { DEFAULT_BORDER_OPTIONS, type StudioDraft } from '../studioTypes';
import { toLockedSilhouette } from './cropSource';
import {
  type CroppedSilhouette,
  REGION_PRESETS,
  type SilhouetteNode,
  type SilhouetteNodeType,
} from './types';

const PREFIXES = 'PQRSTUVWXYZABCDEFGHIJKLMNO';

/** The node's own ID as a province ID, or the next free one if it is taken or does not fit. */
export function toProvinceId(rawId: string, used: Set<string>): string {
  const cleaned = rawId.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (isProvinceId(cleaned) && !used.has(cleaned)) {
    used.add(cleaned);
    return cleaned;
  }

  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const prefix of PREFIXES) {
    for (let i = 0; i < 26 * 26; i++) {
      const candidate = `${prefix}${letters[Math.floor(i / 26)]}${letters[i % 26]}`;
      if (!used.has(candidate)) {
        used.add(candidate);
        return candidate;
      }
    }
  }

  throw new Error('Exhausted province code space.');
}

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

const PROVINCE_TYPES: Record<SilhouetteNodeType, ProvinceType> = {
  land: 'LAND',
  sea: 'SEA',
  impassable: 'IMPASSABLE',
};

export interface StudioHandoffResult {
  draft: StudioDraft;
  summary: string;
}

/**
 * Turns a cropped coastline and the nodes placed on it into a new, unsaved map: 3-letter
 * codes, borders drawn inside the coastline, and edges wherever two provinces share a border.
 * Land next to the sea becomes `COAST`.
 */
export function buildStudioHandoffDraft(
  silhouette: CroppedSilhouette,
  nodes: SilhouetteNode[],
  crop: MapCropSource,
): StudioHandoffResult {
  const usedIds = new Set<string>();
  const provinces: Record<string, ProvinceNodeDef> = {};
  const nodePositions: Record<string, Point> = {};
  for (const node of nodes) {
    const id = toProvinceId(node.id, usedIds);
    provinces[id] = {
      id,
      name: node.id,
      type: PROVINCE_TYPES[node.type],
      isSupplyCenter: node.type === 'land' && node.is_supply_center,
      homePower: null,
      coasts: [],
      armyAdj: [],
      fleetAdj: {},
    };
    nodePositions[id] = { x: Math.round(node.x), y: Math.round(node.y) };
  }

  const { bbox } = silhouette;
  const preset = REGION_PRESETS.find(
    ({ bbox: p }) =>
      p.minLon === bbox.minLon &&
      p.minLat === bbox.minLat &&
      p.maxLon === bbox.maxLon &&
      p.maxLat === bbox.maxLat,
  );
  const scCount = Object.values(provinces).filter(
    (p) => p.isSupplyCenter,
  ).length;
  const empty = createEmptyScratchDraft(makeDraftId(preset?.id ?? 'custom'));
  const bordered = regenerateDraftBorders(
    {
      ...empty,
      manifest: {
        ...empty.manifest,
        name: preset?.label ?? 'Custom Region',
        viewBox: silhouette.viewBox,
        victoryCenters: Math.max(2, Math.floor(scCount / 2) + 1),
      },
      nodes: { ...empty.nodes, provinces },
      geometry: { ...empty.geometry, crop },
      nodePositions,
      lockedSilhouette: toLockedSilhouette(silhouette),
    },
    DEFAULT_BORDER_OPTIONS,
  );
  const { edges } = generateStudioEdgesForDraft(bordered);
  const draft: StudioDraft = {
    ...bordered,
    edges,
    nodes: {
      ...bordered.nodes,
      provinces: syncNodeLayerFromEdges(bordered.nodes.provinces, edges),
    },
  };
  return {
    draft,
    summary: `Drew ${nodes.length} provinces and ${edges.length} connections from your crop.`,
  };
}
