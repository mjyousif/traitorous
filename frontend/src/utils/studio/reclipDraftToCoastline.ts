import polygonClipping from 'polygon-clipping';
import type { MapCropSource, Point } from '../../types/mapPack';
import {
  ensureWinding,
  type PcMultiPolygon,
  pathToMultiPc,
  pointInRing,
  serializeMultiPc,
  toClosedPcRing,
  viewBoxToMultiPc,
} from './pcRingGeometry';
import { syncNodeLayerFromEdges } from './planarGraph';
import { computePolylabel, parseMultiPolygonPath } from './polygonPaths';
import { generateStudioEdgesForDraft } from './studioAutoEdges';
import type { StudioDraft } from './studioTypes';
import type { LockedSilhouetteData, ProjectedPolygon } from './worldCrop/types';

function ptToSegDistSq(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq),
  );
  return (p.x - (a.x + t * dx)) ** 2 + (p.y - (a.y + t * dy)) ** 2;
}

function minRingDistSq(pt: Point, rings: Point[][]): number {
  let best = Number.POSITIVE_INFINITY;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const dSq = ptToSegDistSq(pt, ring[i], ring[(i + 1) % ring.length]);
      if (dSq < best) best = dSq;
    }
  }
  return best;
}

function collectCoastRings(polys: ProjectedPolygon[]): Point[][] {
  const out: Point[][] = [];
  for (const p of polys) {
    if (p.outer.length >= 3) out.push(p.outer);
    for (const h of p.holes) {
      if (h.length >= 3) out.push(h);
    }
  }
  return out;
}

function expandCoastalVertices(
  ring: Point[],
  oldCoastRings: Point[][],
  otherDomainRings: Point[][],
  expandDist = 40,
): Point[] {
  if (ring.length < 3 || oldCoastRings.length === 0) return ring;
  const ccw = ensureWinding(ring, true);
  const n = ccw.length;
  const coastThreshSq = 3.5 * 3.5;
  const neighborThreshSq = 3.0 * 3.0;

  return ccw.map((pt, i) => {
    if (minRingDistSq(pt, oldCoastRings) > coastThreshSq) return pt;
    if (
      otherDomainRings.length > 0 &&
      minRingDistSq(pt, otherDomainRings) <= neighborThreshSq
    ) {
      return pt;
    }
    const prev = ccw[(i - 1 + n) % n];
    const next = ccw[(i + 1) % n];
    const e1x = pt.x - prev.x;
    const e1y = pt.y - prev.y;
    const l1 = Math.hypot(e1x, e1y) || 1;
    const e2x = next.x - pt.x;
    const e2y = next.y - pt.y;
    const l2 = Math.hypot(e2x, e2y) || 1;
    // Outward normal of edge (dx, dy) is (dy, -dx) for a positively wound ring (y down).
    const n1x = e1y / l1;
    const n1y = -e1x / l1;
    const n2x = e2y / l2;
    const n2y = -e2x / l2;
    // Miter offset, so each edge moves out by `expandDist`, not just its corner.
    const miter = Math.min(3, 1 / Math.max(1e-3, 1 + n1x * n2x + n1y * n2y));
    const nx = (n1x + n2x) * miter;
    const ny = (n1y + n2y) * miter;
    if (Math.hypot(nx, ny) < 1e-4) return pt;
    return {
      x: pt.x + nx * expandDist,
      y: pt.y + ny * expandDist,
    };
  });
}

/**
 * Updates `draft.lockedSilhouette` and `draft.geometry.crop`, and automatically
 * re-clips every already-drawn province polygon against the new coastline so
 * switching between `1:110m`, `1:50m`, `1:10m`, or adjusting Vertex Budget
 * sharpens or simplifies existing coastal borders cleanly.
 */
export function reclipDraftToCoastline(
  draft: StudioDraft,
  nextSilhouette: LockedSilhouetteData,
  nextCrop: MapCropSource,
): StudioDraft {
  const baseDraft: StudioDraft = {
    ...draft,
    lockedSilhouette: nextSilhouette,
    geometry: {
      ...draft.geometry,
      crop: nextCrop,
    },
  };

  const provIds = Object.keys(draft.geometry.provinces);
  if (provIds.length === 0 || nextSilhouette.landPolygons.length === 0) {
    return baseDraft;
  }

  const oldCoastRings = collectCoastRings(
    draft.lockedSilhouette?.landPolygons ?? nextSilhouette.landPolygons,
  );
  const newLandMultiPc: PcMultiPolygon = nextSilhouette.landPolygons.map(
    (poly) => [
      toClosedPcRing(poly.outer),
      ...poly.holes.filter((h) => h.length >= 3).map(toClosedPcRing),
    ],
  );
  const vbMultiPc = viewBoxToMultiPc(draft.manifest.viewBox);

  const ringsByProv = new Map<string, Point[][]>();
  for (const pid of provIds) {
    ringsByProv.set(
      pid,
      parseMultiPolygonPath(draft.geometry.provinces[pid]?.path ?? ''),
    );
  }

  const nextGeomProvs = { ...draft.geometry.provinces };
  const nextNodePos = { ...draft.nodePositions };
  const nextStyles = { ...draft.style.provinces };
  let nextImpassable = [...draft.geometry.impassableShapes];

  const claimedLand: PcMultiPolygon[] = [];
  const claimedSea: PcMultiPolygon[] = [];

  for (const pid of provIds.sort()) {
    const prov = draft.nodes.provinces[pid];
    const origGeom = draft.geometry.provinces[pid];
    if (!prov || !origGeom?.path) continue;
    const isSea = prov.type === 'SEA';
    const rings = ringsByProv.get(pid) ?? [];
    if (rings.length === 0) continue;

    const otherDomainRings: Point[][] = [];
    for (const [otherId, otherRings] of ringsByProv) {
      if (otherId === pid) continue;
      const otherProv = draft.nodes.provinces[otherId];
      if (!otherProv) continue;
      if ((otherProv.type === 'SEA') === isSea) {
        otherDomainRings.push(...otherRings);
      }
    }

    const expandedPolys: PcMultiPolygon = rings
      .filter((r) => r.length >= 3)
      .map((r) => [
        toClosedPcRing(
          expandCoastalVertices(r, oldCoastRings, otherDomainRings),
        ),
      ]);

    let candidate: PcMultiPolygon;
    try {
      const unified =
        expandedPolys.length > 0
          ? polygonClipping.union(expandedPolys[0], ...expandedPolys.slice(1))
          : pathToMultiPc(origGeom.path);
      const inBox = polygonClipping.intersection(unified, vbMultiPc);
      candidate = isSea
        ? polygonClipping.difference(inBox, newLandMultiPc)
        : polygonClipping.intersection(inBox, newLandMultiPc);
      for (const prior of isSea ? claimedSea : claimedLand) {
        if (candidate.length === 0) break;
        candidate = polygonClipping.difference(candidate, prior);
      }
    } catch {
      continue;
    }

    const built = serializeMultiPc(candidate);
    if (!built.primaryRing || built.totalArea < 4) {
      continue;
    }
    if (isSea) claimedSea.push(candidate);
    else claimedLand.push(candidate);

    nextGeomProvs[pid] = {
      ...origGeom,
      path: built.path,
    };
    if (prov.type === 'IMPASSABLE') {
      nextImpassable = nextImpassable.map((s) =>
        s.id === `impassable_${pid}` ? { ...s, geometry: built.path } : s,
      );
    }

    const oldPos = nextNodePos[pid];
    if (!oldPos || !pointInRing(oldPos, built.primaryRing)) {
      const center = computePolylabel(built.primaryRing);
      nextNodePos[pid] = center;
      const prevStyle = nextStyles[pid];
      if (prevStyle) {
        nextStyles[pid] = {
          ...prevStyle,
          unit: [center.x, center.y],
          ...(prevStyle.star && { star: [center.x - 16, center.y - 16] }),
          ...(prevStyle.name && {
            name: { ...prevStyle.name, x: center.x, y: center.y + 18 },
          }),
        };
      }
    }
  }

  const reclipped: StudioDraft = {
    ...baseDraft,
    nodePositions: nextNodePos,
    geometry: {
      ...baseDraft.geometry,
      provinces: nextGeomProvs,
      impassableShapes: nextImpassable,
    },
    style: {
      ...baseDraft.style,
      provinces: nextStyles,
    },
  };

  const { edges: autoEdges } = generateStudioEdgesForDraft(reclipped);
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const prevByPair = new Map(
    draft.edges.map((e) => [pairKey(e.from, e.to), e]),
  );
  const merged = autoEdges.map((edge) => {
    const prev = prevByPair.get(pairKey(edge.from, edge.to));
    return prev
      ? {
          ...edge,
          ...(prev.fromCoast && { fromCoast: prev.fromCoast }),
          ...(prev.toCoast && { toCoast: prev.toCoast }),
        }
      : edge;
  });

  return {
    ...reclipped,
    edges: merged,
    nodes: {
      ...reclipped.nodes,
      provinces: syncNodeLayerFromEdges(reclipped.nodes.provinces, merged),
    },
  };
}
