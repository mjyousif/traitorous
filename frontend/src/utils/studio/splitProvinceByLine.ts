import polygonClipping from 'polygon-clipping';
import type { Point } from '../../types/mapPack';
import {
  type PcMultiPolygon,
  type PcRing,
  pathToMultiPc,
  serializeMultiPc,
} from './pcRingGeometry';
import { syncNodeLayerFromEdges } from './planarGraph';
import { computePolylabel } from './polygonPaths';
import { generateStudioEdgesForDraft } from './studioAutoEdges';
import { nextProvinceCode } from './studioDraftMutations';
import type { StudioDraft, StudioEdgeMode } from './studioTypes';

export type SplitProvinceResult =
  | {
      ok: true;
      draft: StudioDraft;
      keptId: string;
      createdId: string;
    }
  | {
      ok: false;
      reason: string;
    };

const MIN_HALF_AREA = 12;
const MAX_EXIT_EXTEND = 16;
const EXIT_STEP = 0.5;
const EXIT_OVERSHOOT = 0.6;

function ringSignedArea(ring: PcRing): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return sum / 2;
}

function multiPcArea(mp: PcMultiPolygon): number {
  let total = 0;
  for (const poly of mp) {
    if (!poly.length) continue;
    total += Math.abs(ringSignedArea(poly[0]));
    for (let h = 1; h < poly.length; h++) {
      total -= Math.abs(ringSignedArea(poly[h]));
    }
  }
  return Math.max(0, total);
}

function pointInRing(pt: Point, ring: PcRing): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInMultiPc(pt: Point, mp: PcMultiPolygon): boolean {
  for (const poly of mp) {
    if (!poly.length) continue;
    if (!pointInRing(pt, poly[0])) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) {
      if (pointInRing(pt, poly[h])) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

/**
 * Extends an endpoint only while it lies inside the target polygon, stopping
 * immediately after exiting so a cut ending on a coast never shoots across a
 * bay or slices off another lobe of the province.
 */
function extendEndpointToExit(
  end: Point,
  prev: Point,
  mp: PcMultiPolygon,
): Point {
  const dx = end.x - prev.x;
  const dy = end.y - prev.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.01) return end;
  if (!pointInMultiPc(end, mp)) return end;
  const ux = dx / len;
  const uy = dy / len;
  for (let d = EXIT_STEP; d <= MAX_EXIT_EXTEND; d += EXIT_STEP) {
    const candidate: Point = { x: end.x + ux * d, y: end.y + uy * d };
    if (!pointInMultiPc(candidate, mp)) {
      return {
        x: candidate.x + ux * EXIT_OVERSHOOT,
        y: candidate.y + uy * EXIT_OVERSHOOT,
      };
    }
  }
  return {
    x: end.x + ux * MAX_EXIT_EXTEND,
    y: end.y + uy * MAX_EXIT_EXTEND,
  };
}

function minDistSqBetweenRings(a: PcRing, b: PcRing): number {
  let best = Number.POSITIVE_INFINITY;
  const stepA = Math.max(1, Math.floor(a.length / 64));
  const stepB = Math.max(1, Math.floor(b.length / 64));
  for (let i = 0; i < a.length; i += stepA) {
    const ax = a[i][0];
    const ay = a[i][1];
    for (let j = 0; j < b.length; j += stepB) {
      const dx = ax - b[j][0];
      const dy = ay - b[j][1];
      const d2 = dx * dx + dy * dy;
      if (d2 < best) best = d2;
    }
  }
  return best;
}

function mergePieceInto(
  target: PcMultiPolygon,
  extra: PcMultiPolygon[number],
): PcMultiPolygon {
  try {
    return polygonClipping.union(target, [extra]);
  } catch {
    return [...target, extra];
  }
}

function buildCutQuads(points: Point[], mp: PcMultiPolygon): PcMultiPolygon[] {
  if (points.length < 2) return [];
  const cleaned: Point[] = [];
  for (const pt of points) {
    const last = cleaned[cleaned.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.5) {
      cleaned.push(pt);
    }
  }
  if (cleaned.length < 2) return [];

  const extStart = extendEndpointToExit(cleaned[0], cleaned[1], mp);
  const extEnd = extendEndpointToExit(
    cleaned[cleaned.length - 1],
    cleaned[cleaned.length - 2],
    mp,
  );

  const path = [extStart, ...cleaned.slice(1, -1), extEnd];
  const eps = 0.25;
  const segQuads: PcMultiPolygon[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) continue;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy * eps;
    const ny = ux * eps;
    // Slight longitudinal overlap closes miter gaps at bends without widening the cut.
    const ax = a.x - ux * eps;
    const ay = a.y - uy * eps;
    const bx = b.x + ux * eps;
    const by = b.y + uy * eps;
    const ring: PcRing = [
      [ax + nx, ay + ny],
      [bx + nx, by + ny],
      [bx - nx, by - ny],
      [ax - nx, ay - ny],
      [ax + nx, ay + ny],
    ];
    segQuads.push([[ring]]);
  }
  return segQuads;
}

function centerOfMultiPc(mp: PcMultiPolygon): Point {
  let best = mp[0];
  let bestArea = -1;
  for (const poly of mp) {
    if (!poly.length) continue;
    const area = Math.abs(ringSignedArea(poly[0]));
    if (area > bestArea) {
      bestArea = area;
      best = poly;
    }
  }
  if (!best || !best[0]?.length) return { x: 0, y: 0 };
  const pts: Point[] = best[0].slice(0, -1).map(([x, y]) => ({ x, y }));
  return computePolylabel(pts);
}

/**
 * Slices a province along an arbitrary polyline `points` into two flush halves.
 * Keeps the existing province on the larger half (preserving its metadata),
 * creates a new province on the smaller half, and links them with an edge.
 */
export function splitProvinceByPolyline(
  draft: StudioDraft,
  points: Point[],
  preferredProvinceId?: string | null,
): SplitProvinceResult {
  if (points.length < 2) {
    return {
      ok: false,
      reason: 'Place at least 2 points across a province to split it.',
    };
  }

  const candidateIds = Object.keys(draft.nodes.provinces);
  if (preferredProvinceId && draft.nodes.provinces[preferredProvinceId]) {
    const idx = candidateIds.indexOf(preferredProvinceId);
    if (idx > 0) {
      candidateIds.splice(idx, 1);
      candidateIds.unshift(preferredProvinceId);
    }
  }

  let hitId: string | null = null;
  let keptMp: PcMultiPolygon | null = null;
  let createdMp: PcMultiPolygon | null = null;

  for (const pid of candidateIds) {
    const geo = draft.geometry.provinces[pid];
    if (!geo?.path) continue;
    const mp = pathToMultiPc(geo.path);
    if (mp.length === 0) continue;
    const segQuads = buildCutQuads(points, mp);
    if (segQuads.length === 0) continue;
    try {
      // Split one polygon of the MultiPolygon at a time so an untouched island
      // (e.g. Sicily sharing a province with Southern Italy) never gets treated
      // as one of the two split halves.
      for (let pIdx = 0; pIdx < mp.length; pIdx++) {
        let sliced: PcMultiPolygon = [mp[pIdx]];
        for (const quad of segQuads) {
          sliced = polygonClipping.difference(sliced, quad);
        }
        const pieces = sliced
          .map((poly) => ({ poly, area: multiPcArea([poly]) }))
          .filter((p) => p.area >= MIN_HALF_AREA)
          .sort((x, y) => y.area - x.area);
        if (pieces.length < 2) continue;

        hitId = pid;
        let halfA: PcMultiPolygon = [pieces[0].poly];
        let halfB: PcMultiPolygon = [pieces[1].poly];
        const ringA = pieces[0].poly[0];
        const ringB = pieces[1].poly[0];
        // Never discard extra slivers of the cut polygon; merge each back into
        // whichever primary half of *that* polygon it sits closest to.
        for (let i = 2; i < pieces.length; i++) {
          const extra = pieces[i].poly;
          const extraRing = extra[0];
          const dA =
            ringA && extraRing
              ? minDistSqBetweenRings(extraRing, ringA)
              : Number.POSITIVE_INFINITY;
          const dB =
            ringB && extraRing
              ? minDistSqBetweenRings(extraRing, ringB)
              : Number.POSITIVE_INFINITY;
          if (dA <= dB) {
            halfA = mergePieceInto(halfA, extra);
          } else {
            halfB = mergePieceInto(halfB, extra);
          }
        }
        // Keep all other untouched polygons of this province on the original ID.
        for (let oIdx = 0; oIdx < mp.length; oIdx++) {
          if (oIdx === pIdx) continue;
          halfA.push(mp[oIdx]);
        }
        keptMp = halfA;
        createdMp = halfB;
        break;
      }
      if (hitId) break;
    } catch {
      // Skip geometries that fail clipping.
    }
  }

  if (!hitId || !keptMp || !createdMp) {
    return {
      ok: false,
      reason: 'Draw the line completely across a province to split it.',
    };
  }

  const keptProv = draft.nodes.provinces[hitId];
  const prefix =
    keptProv.type === 'SEA' ? 'S' : keptProv.type === 'IMPASSABLE' ? 'I' : 'L';
  const createdId = nextProvinceCode(draft.nodes.provinces, prefix);
  const keptGeo = serializeMultiPc(keptMp);
  const createdGeo = serializeMultiPc(createdMp);
  if (!keptGeo || !createdGeo) {
    return { ok: false, reason: 'Could not split province geometry.' };
  }

  const keptCenter = centerOfMultiPc(keptMp);
  const createdCenter = centerOfMultiPc(createdMp);
  const newLabel = `Province ${createdId}`;
  const edgeMode: StudioEdgeMode =
    keptProv.type === 'SEA'
      ? 'fleet'
      : keptProv.type === 'IMPASSABLE'
        ? 'border'
        : 'army';
  const [ea, eb] = hitId < createdId ? [hitId, createdId] : [createdId, hitId];
  const nextEdges = [
    ...draft.edges,
    { id: `e_${ea}_${eb}`, from: ea, to: eb, mode: edgeMode },
  ];

  const baseDraft: StudioDraft = {
    ...draft,
    nodes: {
      ...draft.nodes,
      provinces: {
        ...draft.nodes.provinces,
        [createdId]: {
          id: createdId,
          name: newLabel,
          type: keptProv.type,
          isSupplyCenter: false,
          homePower: null,
          coasts: [],
          armyAdj: [],
          fleetAdj: {},
        },
      },
    },
    nodePositions: {
      ...draft.nodePositions,
      [hitId]: keptCenter,
      [createdId]: createdCenter,
    },
    edges: nextEdges,
    geometry: {
      ...draft.geometry,
      provinces: {
        ...draft.geometry.provinces,
        [hitId]: {
          ...draft.geometry.provinces[hitId],
          path: keptGeo.path,
        },
        [createdId]: {
          path: createdGeo.path,
        },
      },
    },
    style: {
      ...draft.style,
      provinces: {
        ...draft.style.provinces,
        [hitId]: {
          ...draft.style.provinces[hitId],
          unit: [keptCenter.x, keptCenter.y],
          name: {
            ...(draft.style.provinces[hitId]?.name ?? {
              x: keptCenter.x,
              y: keptCenter.y,
              angle: 0,
              size: 13,
            }),
            x: keptCenter.x,
            y: keptCenter.y + 16,
          },
        },
        [createdId]: {
          unit: [createdCenter.x, createdCenter.y],
          name: {
            x: createdCenter.x,
            y: createdCenter.y + 16,
            angle: 0,
            size: 13,
          },
        },
      },
    },
  };

  const withEdges = generateStudioEdgesForDraft(baseDraft);
  const ensuredEdges = withEdges.edges.some(
    (e) => (e.from === ea && e.to === eb) || (e.from === eb && e.to === ea),
  )
    ? withEdges.edges
    : [...withEdges.edges, { id: `e_${ea}_${eb}`, from: ea, to: eb, mode: edgeMode }];

  const finalDraft: StudioDraft = {
    ...baseDraft,
    edges: ensuredEdges,
    nodes: {
      ...baseDraft.nodes,
      provinces: syncNodeLayerFromEdges(
        baseDraft.nodes.provinces,
        ensuredEdges,
      ),
    },
  };

  return {
    ok: true,
    draft: finalDraft,
    keptId: hitId,
    createdId,
  };
}
