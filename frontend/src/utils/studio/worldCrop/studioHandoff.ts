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
import { computePolylabel, parseMultiPolygonPath } from '../polygonPaths';
import {
  buildClippedCoastPaths,
  COAST_OFFSETS,
  computeShorelineCoastAnchor,
  syncAutoCoastTags,
} from '../splitCoasts';
import { generateStudioEdgesForDraft } from '../studioAutoEdges';
import { DEFAULT_BORDER_OPTIONS, type StudioDraft } from '../studioTypes';
import { toLockedSilhouette } from './cropSource';
import { findRegionStarterKit } from './regionStarterPresets';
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
  const { bbox } = silhouette;
  const preset = REGION_PRESETS.find(
    ({ bbox: p }) =>
      p.minLon === bbox.minLon &&
      p.minLat === bbox.minLat &&
      p.maxLon === bbox.maxLon &&
      p.maxLat === bbox.maxLat,
  );
  const starter = preset ? findRegionStarterKit(preset.id) : undefined;
  const starterPowerIds = new Set(starter?.powers.map((p) => p.id) ?? []);

  const usedIds = new Set<string>();
  const provinces: Record<string, ProvinceNodeDef> = {};
  const nodePositions: Record<string, Point> = {};
  const nodeMetaById = new Map<string, SilhouetteNode>();
  for (const node of nodes) {
    const id = toProvinceId(node.id, usedIds);
    const homePower =
      node.homePower && starterPowerIds.has(node.homePower)
        ? node.homePower
        : null;
    provinces[id] = {
      id,
      name: node.name ?? node.id,
      type: PROVINCE_TYPES[node.type],
      isSupplyCenter: node.type === 'land' && node.is_supply_center,
      homePower,
      coasts: [],
      armyAdj: [],
      fleetAdj: {},
    };
    nodePositions[id] = { x: Math.round(node.x), y: Math.round(node.y) };
    nodeMetaById.set(id, node);
  }

  const activeStarterPowers = starter
    ? starter.powers.filter((sp) =>
        Object.values(provinces).some((p) => p.homePower === sp.id),
      )
    : [];
  const useStarterPowers = activeStarterPowers.length >= 2;
  const activePowerIds = new Set(activeStarterPowers.map((p) => p.id));
  if (!useStarterPowers) {
    for (const p of Object.values(provinces)) p.homePower = null;
  }

  const scCount = Object.values(provinces).filter(
    (p) => p.isSupplyCenter,
  ).length;
  const empty = createEmptyScratchDraft(makeDraftId(preset?.id ?? 'custom'));
  const powers = useStarterPowers
    ? activeStarterPowers.map(({ id, name, shortName, adjective }) => ({
        id,
        name,
        shortName,
        adjective,
      }))
    : empty.nodes.powers;
  const powerStyles = useStarterPowers
    ? Object.fromEntries(
        activeStarterPowers.map((p) => [
          p.id,
          { color: p.color, flagDesign: p.flagDesign },
        ]),
      )
    : empty.style.powers;

  const bordered = regenerateDraftBorders(
    {
      ...empty,
      manifest: {
        ...empty.manifest,
        name: preset?.label ?? 'Custom Region',
        viewBox: silhouette.viewBox,
        victoryCenters: Math.max(2, Math.floor(scCount / 2) + 1),
      },
      nodes: { ...empty.nodes, powers, provinces },
      style: { ...empty.style, powers: powerStyles },
      geometry: { ...empty.geometry, crop },
      nodePositions,
      lockedSilhouette: toLockedSilhouette(silhouette),
    },
    DEFAULT_BORDER_OPTIONS,
  );
  const { edges: rawEdges } = generateStudioEdgesForDraft(bordered);
  const preSynced = syncNodeLayerFromEdges(bordered.nodes.provinces, rawEdges);

  // Attach starter split coasts only to provinces that border water (`COAST`),
  // seed directional fleet anchors, and assign each fleet edge to its facing coast.
  const pickFacingCoast = (
    selfId: string,
    peerId: string,
    coasts: string[],
  ): string => {
    const a = nodePositions[selfId];
    const b = nodePositions[peerId];
    if (!a || !b || coasts.length === 0) return coasts[0];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const preferred =
      Math.abs(dy) >= Math.abs(dx)
        ? dy < 0
          ? ['NC', 'EC', 'WC', 'SC']
          : ['SC', 'EC', 'WC', 'NC']
        : dx < 0
          ? ['WC', 'NC', 'SC', 'EC']
          : ['EC', 'NC', 'SC', 'WC'];
    return preferred.find((c) => coasts.includes(c)) ?? coasts[0];
  };

  const withCoasts: Record<string, ProvinceNodeDef> = { ...preSynced };
  const nextProvStyles = { ...bordered.style.provinces };
  const nextGeomProvs = { ...bordered.geometry.provinces };
  for (const [id, prov] of Object.entries(withCoasts)) {
    const metaCoasts = nodeMetaById.get(id)?.coasts;
    if (!metaCoasts?.length || prov.type !== 'COAST') continue;
    withCoasts[id] = { ...prov, coasts: [...metaCoasts] };
    const ps = nextProvStyles[id];
    const pos = nodePositions[id] ?? { x: 100, y: 100 };
    const [ux, uy] = ps?.unit ?? [pos.x, pos.y];
    const coastAnchors: Record<string, [number, number]> = {
      ...(ps?.coasts ?? {}),
    };
    for (const c of metaCoasts) {
      if (!coastAnchors[c]) {
        const [ox, oy] = COAST_OFFSETS[c] ?? [14, -10];
        coastAnchors[c] = [Math.round(ux + ox), Math.round(uy + oy)];
      }
    }
    nextProvStyles[id] = {
      ...(ps ?? { unit: [ux, uy] }),
      coasts: coastAnchors,
    };
  }

  const edges = rawEdges.map((edge) => {
    if (edge.mode !== 'fleet' && edge.mode !== 'both') return edge;
    const pFrom = withCoasts[edge.from];
    const pTo = withCoasts[edge.to];
    const fromCoast =
      pFrom?.coasts.length > 0
        ? pickFacingCoast(edge.from, edge.to, pFrom.coasts)
        : edge.fromCoast;
    const toCoast =
      pTo?.coasts.length > 0
        ? pickFacingCoast(edge.to, edge.from, pTo.coasts)
        : edge.toCoast;
    return {
      ...edge,
      ...(fromCoast ? { fromCoast } : {}),
      ...(toCoast ? { toCoast } : {}),
    };
  });
  const syncedProvinces = syncNodeLayerFromEdges(withCoasts, edges);
  for (const [id, prov] of Object.entries(syncedProvinces)) {
    if (prov.coasts.length === 0) continue;
    const geom = nextGeomProvs[id];
    if (!geom?.path) continue;
    const rings = parseMultiPolygonPath(geom.path);
    const primaryRing = rings[0];
    const center = primaryRing
      ? computePolylabel(primaryRing)
      : (nodePositions[id] ?? { x: 100, y: 100 });
    const coastAnchors: Record<string, [number, number]> = {};
    for (const coast of prov.coasts) {
      const targets = (prov.fleetAdj[coast] ?? [])
        .map((t) => nodePositions[t.split('/')[0]])
        .filter((pt): pt is Point => Boolean(pt));
      coastAnchors[coast] = primaryRing
        ? computeShorelineCoastAnchor(primaryRing, center, coast, targets)
        : (nextProvStyles[id]?.coasts?.[coast] ?? [
            Math.round(center.x + (COAST_OFFSETS[coast]?.[0] ?? 14)),
            Math.round(center.y + (COAST_OFFSETS[coast]?.[1] ?? -10)),
          ]);
    }
    const coastPaths = buildClippedCoastPaths(
      geom.path,
      prov.coasts,
      coastAnchors,
    );
    nextGeomProvs[id] = {
      ...geom,
      ...(Object.keys(coastPaths).length > 0 && { coastPaths }),
    };
    const ps = nextProvStyles[id];
    nextProvStyles[id] = {
      ...(ps ?? { unit: [center.x, center.y] }),
      coasts: coastAnchors,
    };
  }
  const coastTags = syncAutoCoastTags(
    bordered.style.coastTags,
    syncedProvinces,
    nextProvStyles,
  );
  const startingUnits = useStarterPowers
    ? Object.entries(syncedProvinces).flatMap(([id, prov]) => {
        const meta = nodeMetaById.get(id);
        if (
          !meta?.startUnit ||
          !prov.homePower ||
          !activePowerIds.has(prov.homePower)
        ) {
          return [];
        }
        const unitType: 'A' | 'F' =
          meta.startUnit === 'F' && prov.type === 'LAND' ? 'A' : meta.startUnit;
        const coast =
          unitType === 'F' && prov.coasts.length > 0
            ? meta.startCoast && prov.coasts.includes(meta.startCoast)
              ? meta.startCoast
              : prov.coasts[0]
            : null;
        return [
          {
            id: `${prov.homePower}_${unitType}_${id}`,
            power: prov.homePower,
            unitType,
            province: id,
            coast,
          },
        ];
      })
    : [];

  const draft: StudioDraft = {
    ...bordered,
    edges,
    geometry: { ...bordered.geometry, provinces: nextGeomProvs },
    style: { ...bordered.style, provinces: nextProvStyles, coastTags },
    nodes: {
      ...bordered.nodes,
      provinces: syncedProvinces,
      startingUnits,
    },
  };
  return {
    draft,
    summary: useStarterPowers
      ? `Loaded ${preset?.label ?? 'preset'} with ${nodes.length} provinces, ${activeStarterPowers.length} nations, and ${startingUnits.length} units.`
      : `Drew ${nodes.length} provinces and ${edges.length} connections from your crop.`,
  };
}
