import polygonClipping from 'polygon-clipping';
import type { Point } from '../../types/mapPack';
import {
  type PcMultiPolygon,
  pathToMultiPc,
  pointInRing,
  serializeMultiPc,
  toClosedPcRing,
  viewBoxToMultiPc,
} from './pcRingGeometry';
import { syncNodeLayerFromEdges } from './planarGraph';
import { computePolylabel } from './polygonPaths';
import { generateStudioEdgesForDraft } from './studioAutoEdges';
import {
  nextProvinceCode,
  removeProvinceFromDraft,
} from './studioDraftMutations';
import type { BorderOverlapMode, StudioDraft } from './studioTypes';

export type DrawnProvinceTerrain = 'LAND' | 'SEA' | 'IMPASSABLE';

export interface ApplyDrawnProvinceOptions {
  terrain: DrawnProvinceTerrain;
  overlapMode?: BorderOverlapMode;
}

export type ApplyDrawnProvinceResult =
  | {
      ok: true;
      draft: StudioDraft;
      provinceId: string;
      carvedIds: string[];
      removedIds: string[];
    }
  | {
      ok: false;
      reason: string;
    };

const MIN_PROVINCE_AREA = 16;
const MIN_REMAINING_NEIGHBOR_AREA = 12;

/**
 * Turns a closed magnetic border loop into a new province in `draft`:
 * 1. Clips against the locked Natural Earth coastline (`landPolygons`) when present.
 * 2. Fits flush against existing same-domain provinces (`flush`) or carves into them (`carve`).
 * 3. Places its node/markers at `computePolylabel` and updates touching adjacency edges.
 */
export function applyDrawnProvinceToDraft(
  draft: StudioDraft,
  rawPoints: Point[],
  options: ApplyDrawnProvinceOptions,
): ApplyDrawnProvinceResult {
  const overlapMode = options.overlapMode ?? 'flush';
  const { terrain } = options;

  const cleaned: Point[] = [];
  for (const pt of rawPoints) {
    const last = cleaned[cleaned.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.5) {
      cleaned.push(pt);
    }
  }
  if (
    cleaned.length >= 2 &&
    Math.hypot(
      cleaned[0].x - cleaned[cleaned.length - 1].x,
      cleaned[0].y - cleaned[cleaned.length - 1].y,
    ) < 0.75
  ) {
    cleaned.pop();
  }
  if (cleaned.length < 3) {
    return {
      ok: false,
      reason: 'Place at least 3 distinct points before closing a province.',
    };
  }

  let candidate: PcMultiPolygon;
  try {
    candidate = polygonClipping.intersection(
      [[toClosedPcRing(cleaned)]],
      viewBoxToMultiPc(draft.manifest.viewBox),
    );
  } catch {
    return {
      ok: false,
      reason: 'Drawn border crossed itself in a way that could not be closed.',
    };
  }

  const hasLockedCoast = Boolean(
    draft.lockedSilhouette && draft.lockedSilhouette.landPolygons.length > 0,
  );
  if (hasLockedCoast && draft.lockedSilhouette) {
    const landMultiPc: PcMultiPolygon = draft.lockedSilhouette.landPolygons.map(
      (poly) => [
        toClosedPcRing(poly.outer),
        ...poly.holes.filter((h) => h.length >= 3).map(toClosedPcRing),
      ],
    );
    try {
      candidate =
        terrain === 'SEA'
          ? polygonClipping.difference(candidate, landMultiPc)
          : polygonClipping.intersection(candidate, landMultiPc);
    } catch {
      return {
        ok: false,
        reason: 'Could not clip the drawn border against the coastline.',
      };
    }
  }

  if (candidate.length === 0) {
    return {
      ok: false,
      reason:
        terrain === 'SEA'
          ? 'That loop covers only land. Switch to Draw Land or draw over water.'
          : 'That loop covers only water. Switch to Draw Sea or draw over land.',
    };
  }

  const isSameDomain = (otherType: string) =>
    terrain === 'SEA' ? otherType === 'SEA' : otherType !== 'SEA';

  const sameDomainEntries: { id: string; multi: PcMultiPolygon }[] = [];
  for (const [pid, prov] of Object.entries(draft.nodes.provinces)) {
    if (!isSameDomain(prov.type)) continue;
    const geom = draft.geometry.provinces[pid];
    if (!geom?.path) continue;
    const multi = pathToMultiPc(geom.path);
    if (multi.length > 0) sameDomainEntries.push({ id: pid, multi });
  }

  let nextDraft = draft;
  const carvedIds: string[] = [];
  const removedIds: string[] = [];

  if (overlapMode === 'flush') {
    for (const entry of sameDomainEntries) {
      try {
        candidate = polygonClipping.difference(candidate, entry.multi);
      } catch {
        // Keep candidate as-is if a neighbor ring is malformed.
      }
      if (candidate.length === 0) break;
    }
  }

  const builtNew = serializeMultiPc(candidate);
  if (!builtNew.primaryRing || builtNew.totalArea < MIN_PROVINCE_AREA) {
    return {
      ok: false,
      reason:
        overlapMode === 'flush' && sameDomainEntries.length > 0
          ? 'No unclaimed space left inside that loop (enable Carve to split or reshape existing provinces).'
          : 'Drawn province is too small.',
    };
  }

  if (overlapMode === 'carve') {
    for (const entry of sameDomainEntries) {
      let diff: PcMultiPolygon;
      try {
        diff = polygonClipping.difference(entry.multi, candidate);
      } catch {
        continue;
      }
      const prevArea = serializeMultiPc(entry.multi).totalArea;
      const nextBuilt = serializeMultiPc(diff);
      if (Math.abs(prevArea - nextBuilt.totalArea) < 0.5) {
        continue;
      }
      if (
        !nextBuilt.primaryRing ||
        nextBuilt.totalArea < MIN_REMAINING_NEIGHBOR_AREA
      ) {
        nextDraft = removeProvinceFromDraft(nextDraft, entry.id);
        removedIds.push(entry.id);
        continue;
      }
      carvedIds.push(entry.id);
      const oldPos = nextDraft.nodePositions[entry.id];
      const keepOldPos = oldPos && pointInRing(oldPos, nextBuilt.primaryRing);
      const nextAnchor = keepOldPos
        ? oldPos
        : computePolylabel(nextBuilt.primaryRing);
      const prevStyle = nextDraft.style.provinces[entry.id];
      nextDraft = {
        ...nextDraft,
        nodePositions: {
          ...nextDraft.nodePositions,
          [entry.id]: nextAnchor,
        },
        geometry: {
          ...nextDraft.geometry,
          provinces: {
            ...nextDraft.geometry.provinces,
            [entry.id]: {
              ...nextDraft.geometry.provinces[entry.id],
              path: nextBuilt.path,
            },
          },
          impassableShapes: nextDraft.geometry.impassableShapes.map((s) =>
            s.id === `impassable_${entry.id}`
              ? { ...s, geometry: nextBuilt.path }
              : s,
          ),
        },
        style: {
          ...nextDraft.style,
          provinces: {
            ...nextDraft.style.provinces,
            [entry.id]:
              keepOldPos && prevStyle
                ? prevStyle
                : {
                    ...prevStyle,
                    unit: [nextAnchor.x, nextAnchor.y],
                    ...(prevStyle?.star && {
                      star: [nextAnchor.x - 16, nextAnchor.y - 16],
                    }),
                    name: {
                      x: nextAnchor.x,
                      y: nextAnchor.y + 18,
                      angle: prevStyle?.name?.angle ?? 0,
                      size: prevStyle?.name?.size ?? 12,
                    },
                  },
          },
        },
      };
    }
  }

  let nextImpassableShapes = nextDraft.geometry.impassableShapes;
  if (terrain !== 'SEA' && nextImpassableShapes.length > 0) {
    nextImpassableShapes = nextImpassableShapes.flatMap((shape) => {
      if (shape.id !== 'impassable_unseeded_land' || shape.kind !== 'path') {
        return [shape];
      }
      const multi = pathToMultiPc(shape.geometry);
      if (multi.length === 0) return [];
      try {
        const trimmed = serializeMultiPc(
          polygonClipping.difference(multi, candidate),
        );
        return trimmed.path ? [{ ...shape, geometry: trimmed.path }] : [];
      } catch {
        return [shape];
      }
    });
  }

  const prefix = terrain === 'SEA' ? 'S' : terrain === 'IMPASSABLE' ? 'M' : 'L';
  const provinceId = nextProvinceCode(nextDraft.nodes.provinces, prefix);
  const center = computePolylabel(builtNew.primaryRing);
  const defaultName =
    terrain === 'SEA'
      ? `Sea ${provinceId}`
      : terrain === 'IMPASSABLE'
        ? `Peak ${provinceId}`
        : `Province ${provinceId}`;

  if (terrain === 'IMPASSABLE') {
    nextImpassableShapes = [
      ...nextImpassableShapes,
      {
        id: `impassable_${provinceId}`,
        kind: 'path',
        geometry: builtNew.path,
      },
    ];
  }

  const withProvince: StudioDraft = {
    ...nextDraft,
    nodes: {
      ...nextDraft.nodes,
      provinces: {
        ...nextDraft.nodes.provinces,
        [provinceId]: {
          id: provinceId,
          name: defaultName,
          type: terrain,
          isSupplyCenter: false,
          homePower: null,
          coasts: [],
          armyAdj: [],
          fleetAdj: {},
        },
      },
    },
    geometry: {
      ...nextDraft.geometry,
      provinces: {
        ...nextDraft.geometry.provinces,
        [provinceId]: { path: builtNew.path },
      },
      impassableShapes: nextImpassableShapes,
    },
    style: {
      ...nextDraft.style,
      provinces: {
        ...nextDraft.style.provinces,
        [provinceId]: {
          unit: [center.x, center.y],
          name: {
            x: center.x,
            y: center.y + 18,
            angle: 0,
            size: terrain === 'SEA' ? 11 : 12,
          },
        },
      },
    },
    nodePositions: {
      ...nextDraft.nodePositions,
      [provinceId]: center,
    },
  };

  const { edges: autoEdges } = generateStudioEdgesForDraft(withProvince);
  const touchedIds = new Set<string>([provinceId, ...carvedIds, ...removedIds]);
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const prevUntouchedByPair = new Map(
    nextDraft.edges
      .filter((e) => !touchedIds.has(e.from) && !touchedIds.has(e.to))
      .map((e) => [pairKey(e.from, e.to), e]),
  );
  const mergedMap = new Map<string, (typeof autoEdges)[number]>();
  for (const [k, prevEdge] of prevUntouchedByPair) {
    mergedMap.set(k, prevEdge);
  }
  for (const edge of autoEdges) {
    const k = pairKey(edge.from, edge.to);
    const preserved = prevUntouchedByPair.get(k);
    mergedMap.set(k, preserved ?? edge);
  }
  const edges = Array.from(mergedMap.values()).sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  const syncedProvinces = syncNodeLayerFromEdges(
    withProvince.nodes.provinces,
    edges,
  );

  return {
    ok: true,
    draft: {
      ...withProvince,
      edges,
      nodes: {
        ...withProvince.nodes,
        provinces: syncedProvinces,
      },
    },
    provinceId,
    carvedIds,
    removedIds,
  };
}
