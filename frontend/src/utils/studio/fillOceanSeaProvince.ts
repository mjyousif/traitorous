import polygonClipping from 'polygon-clipping';
import type { Point } from '../../types/mapPack';
import {
  type PcMultiPolygon,
  type PcPolygon,
  type PcRing,
  pathToMultiPc,
  serializeMultiPc,
  toClosedPcRing,
  viewBoxToMultiPc,
} from './pcRingGeometry';
import { syncNodeLayerFromEdges } from './planarGraph';
import { computePolylabel } from './polygonPaths';
import { generateStudioEdgesForDraft } from './studioAutoEdges';
import { nextProvinceCode } from './studioDraftMutations';
import type { StudioDraft } from './studioTypes';
import type { LockedSilhouetteData } from './worldCrop/types';

export type FillOceanResult =
  | {
      ok: true;
      draft: StudioDraft;
      provinceId: string;
    }
  | {
      ok: false;
      reason: string;
    };

const MIN_WATER_AREA = 12;

function ringSignedArea(ring: PcRing): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return sum / 2;
}

function polyArea(poly: PcPolygon): number {
  if (!poly.length) return 0;
  let total = Math.abs(ringSignedArea(poly[0]));
  for (let h = 1; h < poly.length; h++) {
    total -= Math.abs(ringSignedArea(poly[h]));
  }
  return Math.max(0, total);
}

/**
 * Creates a single SEA province covering all open water in the map viewBox
 * (minus all coastline land polygons and any existing SEA provinces) so the
 * creator can immediately carve it into individual sea zones with Split.
 */
export function fillOceanSeaProvince(
  draft: StudioDraft,
  silhouetteOverride?: LockedSilhouetteData | null,
): FillOceanResult {
  const sil = silhouetteOverride ?? draft.lockedSilhouette;
  if (!sil || sil.landPolygons.length === 0) {
    return {
      ok: false,
      reason: 'No coastline data available to fill ocean.',
    };
  }

  let waterMp: PcMultiPolygon = viewBoxToMultiPc(draft.manifest.viewBox);

  const landPolys: PcPolygon[] = [];
  for (const poly of sil.landPolygons) {
    if (poly.outer.length < 3) continue;
    // Omit inland lake holes so the premade ocean province covers only open ocean
    // and never traps stale lake subpaths above the coastline backdrop.
    landPolys.push([toClosedPcRing(poly.outer)]);
  }

  try {
    if (landPolys.length > 0) {
      waterMp = polygonClipping.difference(waterMp, landPolys);
    }
  } catch {
    // Fallback: subtract one land polygon at a time to tolerate tricky rings.
    for (const lp of landPolys) {
      try {
        waterMp = polygonClipping.difference(waterMp, [lp]);
      } catch {
        // Skip invalid polygon.
      }
    }
  }

  // Exclude existing SEA provinces so clicking Fill Ocean never overlaps them.
  for (const [pid, prov] of Object.entries(draft.nodes.provinces)) {
    if (prov.type !== 'SEA') continue;
    const geo = draft.geometry.provinces[pid];
    if (!geo?.path) continue;
    const seaMp = pathToMultiPc(geo.path);
    if (seaMp.length === 0) continue;
    try {
      waterMp = polygonClipping.difference(waterMp, seaMp);
    } catch {
      // Skip invalid sea geometry.
    }
  }

  const kept = waterMp.filter((poly) => polyArea(poly) >= MIN_WATER_AREA);
  if (kept.length === 0) {
    return {
      ok: false,
      reason: 'No uncovered ocean area remains to fill.',
    };
  }

  const geo = serializeMultiPc(kept);
  if (!geo.path) {
    return {
      ok: false,
      reason: 'Could not build ocean province geometry.',
    };
  }

  const center: Point =
    geo.primaryRing && geo.primaryRing.length >= 3
      ? computePolylabel(geo.primaryRing)
      : {
          x: draft.manifest.viewBox.x + draft.manifest.viewBox.width / 2,
          y: draft.manifest.viewBox.y + draft.manifest.viewBox.height / 2,
        };

  const provinceId = nextProvinceCode(draft.nodes.provinces, 'S');
  const label = `Ocean (${provinceId})`;

  const baseDraft: StudioDraft = {
    ...draft,
    nodes: {
      ...draft.nodes,
      provinces: {
        ...draft.nodes.provinces,
        [provinceId]: {
          id: provinceId,
          name: label,
          type: 'SEA',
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
      [provinceId]: center,
    },
    geometry: {
      ...draft.geometry,
      provinces: {
        ...draft.geometry.provinces,
        [provinceId]: {
          path: geo.path,
        },
      },
    },
    style: {
      ...draft.style,
      provinces: {
        ...draft.style.provinces,
        [provinceId]: {
          unit: [center.x, center.y],
          name: {
            x: center.x,
            y: center.y + 16,
            angle: 0,
            size: 13,
          },
        },
      },
    },
  };

  const withEdges = generateStudioEdgesForDraft(baseDraft);
  return {
    ok: true,
    provinceId,
    draft: {
      ...baseDraft,
      edges: withEdges.edges,
      nodes: {
        ...baseDraft.nodes,
        provinces: syncNodeLayerFromEdges(
          baseDraft.nodes.provinces,
          withEdges.edges,
        ),
      },
    },
  };
}
