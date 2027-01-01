import polygonClipping from 'polygon-clipping';
import type { Point } from '../../types/mapPack';
import {
  type PcMultiPolygon,
  pathToMultiPc,
  serializeMultiPc,
} from './pcRingGeometry';
import { syncNodeLayerFromEdges } from './planarGraph';
import { computePolylabel } from './polygonPaths';
import type { StudioDraft, StudioEdge } from './studioTypes';

export type MergeProvincesResult =
  | {
      ok: true;
      draft: StudioDraft;
      keptId: string;
      mergedCount: number;
    }
  | {
      ok: false;
      reason: string;
    };

/**
 * Merges two or more provinces into the first selected province (`ids[0]`),
 * unioning their geometries, preserving `ids[0]`'s metadata, and re-wiring
 * adjacency edges and starting units onto the kept province.
 */
export function mergeProvincesInDraft(
  draft: StudioDraft,
  ids: string[],
): MergeProvincesResult {
  const uniqueIds = Array.from(
    new Set(ids.filter((id) => Boolean(draft.nodes.provinces[id]))),
  );
  if (uniqueIds.length < 2) {
    return {
      ok: false,
      reason: 'Select at least 2 provinces to merge.',
    };
  }

  const keepId = uniqueIds[0];
  const removeSet = new Set(uniqueIds.slice(1));

  let combined: PcMultiPolygon = [];
  for (const id of uniqueIds) {
    const path = draft.geometry.provinces[id]?.path;
    if (!path) continue;
    const mp = pathToMultiPc(path);
    if (mp.length === 0) continue;
    if (combined.length === 0) {
      combined = mp;
      continue;
    }
    try {
      combined = polygonClipping.union(combined, mp);
    } catch {
      combined = [...combined, ...mp];
    }
  }

  if (combined.length === 0) {
    return { ok: false, reason: 'Could not merge province geometries.' };
  }

  const geo = serializeMultiPc(combined);
  if (!geo.path) {
    return { ok: false, reason: 'Could not serialize merged geometry.' };
  }

  const center: Point =
    geo.primaryRing && geo.primaryRing.length >= 3
      ? computePolylabel(geo.primaryRing)
      : (draft.nodePositions[keepId] ?? { x: 0, y: 0 });

  const nextProvs = { ...draft.nodes.provinces };
  const nextPositions = { ...draft.nodePositions, [keepId]: center };
  const nextGeo = {
    ...draft.geometry.provinces,
    [keepId]: {
      ...draft.geometry.provinces[keepId],
      path: geo.path,
    },
  };
  const nextStyles = {
    ...draft.style.provinces,
    [keepId]: {
      ...draft.style.provinces[keepId],
      unit: [center.x, center.y] as [number, number],
      name: {
        ...(draft.style.provinces[keepId]?.name ?? {
          x: center.x,
          y: center.y + 16,
          angle: 0,
          size: 13,
        }),
        x: center.x,
        y: center.y + 16,
      },
    },
  };

  for (const rid of removeSet) {
    delete nextProvs[rid];
    delete nextPositions[rid];
    delete nextGeo[rid];
    delete nextStyles[rid];
  }

  // Re-wire edges to keepId, dropping internal edges and deduplicating pairs.
  const seenPairs = new Set<string>();
  const nextEdges: StudioEdge[] = [];
  for (const e of draft.edges) {
    const from = removeSet.has(e.from) ? keepId : e.from;
    const to = removeSet.has(e.to) ? keepId : e.to;
    if (from === to) continue;
    const [a, b] = from < to ? [from, to] : [to, from];
    const pairKey = `${a}|${b}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);
    nextEdges.push({ ...e, id: `e_${a}_${b}`, from: a, to: b });
  }

  const syncedProvs = syncNodeLayerFromEdges(nextProvs, nextEdges);
  const nextUnits = draft.nodes.startingUnits.map((u) =>
    removeSet.has(u.province) ? { ...u, province: keepId, coast: null } : u,
  );

  return {
    ok: true,
    keptId: keepId,
    mergedCount: uniqueIds.length,
    draft: {
      ...draft,
      nodes: {
        ...draft.nodes,
        provinces: syncedProvs,
        startingUnits: nextUnits,
      },
      nodePositions: nextPositions,
      edges: nextEdges,
      geometry: {
        ...draft.geometry,
        provinces: nextGeo,
      },
      style: {
        ...draft.style,
        provinces: nextStyles,
      },
    },
  };
}
