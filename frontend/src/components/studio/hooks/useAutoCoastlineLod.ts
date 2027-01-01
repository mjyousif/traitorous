import { useEffect, useMemo, useRef, useState } from 'react';
import type { NaturalEarthResolution, Point } from '../../../types/mapPack';
import { parseMultiPolygonPath } from '../../../utils/studio/polygonPaths';
import type { StudioDraft, StudioStage } from '../../../utils/studio/studioTypes';
import { toLockedSilhouette } from '../../../utils/studio/worldCrop/cropSource';
import { loadNaturalEarthBundle } from '../../../utils/studio/worldCrop/naturalEarthLoader';
import { buildCroppedSilhouette } from '../../../utils/studio/worldCrop/silhouetteGeometry';
import type {
  LockedSilhouetteData,
  ProjectedPolygon,
} from '../../../utils/studio/worldCrop/types';

export interface UseAutoCoastlineLodOptions {
  draft: StudioDraft;
  stage: StudioStage;
  active: boolean;
  hideSmallIslands?: boolean;
  erasedIslandKeys?: ReadonlySet<string>;
}

export interface AutoCoastlineLodResult {
  /** Draft with the 1:10m `lockedSilhouette` overlaid for display and magnetic snapping. */
  displayDraft: StudioDraft;
  resolution: NaturalEarthResolution | null;
  loading: boolean;
}

const TARGET_RESOLUTION: NaturalEarthResolution = '10m';
// Physical area thresholds (in cosine-corrected deg²) so hiding scales with
// the real-world size of the cropped map rather than fixed SVG pixels.
// ~0.25 deg² (~2,500 km²) keeps Sicily, Sardinia, Corsica, Crete, Cyprus,
// Mallorca, Puerto Rico, and Jamaica while clearing tiny archipelagos.
const SMALL_ISLAND_MIN_DEG_SQ = 0.25;
// ~0.5 deg² (~5,000 km²) keeps the Great Lakes and major inland seas while
// clearing smaller regional lakes.
const SMALL_LAKE_MIN_DEG_SQ = 0.5;
const FALLBACK_ISLAND_AREA_THRESHOLD = 150;
const FALLBACK_LAKE_AREA_THRESHOLD = 500;

function ringAbsArea(ring: Point[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
  }
  return Math.abs(sum) * 0.5;
}

function pointInOuterRing(pt: Point, ring: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    const intersects =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Deterministic key for a projected coastline or lake hole ring so erasures persist across toggles. */
export function islandPolygonKey(poly: ProjectedPolygon): string {
  const first = poly.outer[0];
  if (!first) return '';
  return `${poly.outer.length}:${first.x.toFixed(1)},${first.y.toFixed(1)}`;
}

function holeRingKey(hole: Point[]): string {
  const first = hole[0];
  if (!first) return '';
  return `h:${hole.length}:${first.x.toFixed(1)},${first.y.toFixed(1)}`;
}

/**
 * Returns the key of the island or lake under `pt`, refusing to erase the
 * largest mainland landmass(es) (>= 25% of the max polygon area).
 */
export function findErasableIslandKeyAtPoint(
  polys: ProjectedPolygon[],
  pt: Point,
): string | null {
  if (polys.length === 0) return null;
  let maxArea = 0;
  for (const poly of polys) {
    const a = ringAbsArea(poly.outer);
    if (a > maxArea) maxArea = a;
    // Check lake holes first so clicking a lake inside a continent erases the lake, not the continent.
    for (const hole of poly.holes) {
      if (pointInOuterRing(pt, hole)) {
        return holeRingKey(hole);
      }
    }
  }
  const eraseCap = maxArea * 0.25;
  let bestKey: string | null = null;
  let bestArea = Number.POSITIVE_INFINITY;
  for (const poly of polys) {
    const a = ringAbsArea(poly.outer);
    if (a >= eraseCap) continue;
    if (!pointInOuterRing(pt, poly.outer)) continue;
    if (a < bestArea) {
      bestArea = a;
      bestKey = islandPolygonKey(poly);
    }
  }
  return bestKey;
}

/**
 * Ensures all post-crop Studio steps (Nations, Provinces, Cartography, Publish)
 * always display and snap against the highest-detail 1:10m Natural Earth
 * coastline for the cropped region, independent of zoom level.
 * Overlays `lockedSilhouette` in memory without mutating the saved draft so
 * loading never pollutes Undo history, marks unsaved changes, or re-clips
 * already-drawn provinces.
 */
export function useAutoCoastlineLod({
  draft,
  active,
  hideSmallIslands = false,
  erasedIslandKeys,
}: UseAutoCoastlineLodOptions): AutoCoastlineLodResult {
  const crop = draft.geometry.crop;
  const viewBox = draft.manifest.viewBox;
  const [overrideSil, setOverrideSil] = useState<{
    key: string;
    silhouette: LockedSilhouetteData;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  const cacheRef = useRef<Map<string, LockedSilhouetteData>>(new Map());
  const reqIdRef = useRef(0);

  const cropScopeKey = useMemo(() => {
    if (!crop) return '';
    const hasGlaciated = crop.layers.includes('glaciated') ? '1' : '0';
    const b = crop.bbox;
    return `${b.minLon},${b.minLat},${b.maxLon},${b.maxLat}|${crop.maxVertices}|${viewBox.width}x${viewBox.height}|${hasGlaciated}`;
  }, [crop, viewBox.height, viewBox.width]);

  // Seed cache when the draft already starts at 1:10m so we avoid refetching.
  useEffect(() => {
    if (
      !crop ||
      !draft.lockedSilhouette ||
      !cropScopeKey ||
      crop.resolution !== TARGET_RESOLUTION
    ) {
      return;
    }
    const key = `${cropScopeKey}|${TARGET_RESOLUTION}`;
    if (!cacheRef.current.has(key)) {
      cacheRef.current.set(key, draft.lockedSilhouette);
    }
  }, [crop, cropScopeKey, draft.lockedSilhouette]);

  useEffect(() => {
    if (!active || !crop || !cropScopeKey) {
      setLoading(false);
      return;
    }
    const cacheKey = `${cropScopeKey}|${TARGET_RESOLUTION}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setOverrideSil({ key: cacheKey, silhouette: cached });
      setLoading(false);
      return;
    }

    const reqId = ++reqIdRef.current;
    setLoading(true);
    let cancelled = false;

    loadNaturalEarthBundle(TARGET_RESOLUTION, {
      loadRivers: true,
      loadBorders: true,
      loadAdmin1: true,
      loadGlaciated: crop.layers.includes('glaciated'),
    })
      .then((bundle) => {
        if (cancelled || reqId !== reqIdRef.current) return;
        const built = buildCroppedSilhouette({
          bbox: crop.bbox,
          projection: 'equirectangular',
          resolution: TARGET_RESOLUTION,
          landData: bundle.land,
          lakesData: bundle.lakes,
          riversData: bundle.rivers,
          bordersData: bundle.borders,
          admin1Data: bundle.admin1,
          glaciatedData: bundle.glaciated,
          viewBox,
          maxVertices: Math.max(crop.maxVertices, 16000),
        });
        const sil = toLockedSilhouette(built);
        cacheRef.current.set(cacheKey, sil);
        setOverrideSil({ key: cacheKey, silhouette: sil });
      })
      .catch(() => {
        // Keep displaying the draft's existing silhouette if fetching 1:10m fails.
      })
      .finally(() => {
        if (!cancelled && reqId === reqIdRef.current) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [active, crop, cropScopeKey, viewBox]);

  const activeOverride =
    active &&
    crop &&
    overrideSil &&
    overrideSil.key === `${cropScopeKey}|${TARGET_RESOLUTION}`
      ? overrideSil
      : null;

  const displayDraft = useMemo(() => {
    const baseSil = activeOverride?.silhouette ?? draft.lockedSilhouette;
    if (!baseSil) return draft;
    const hasErased = Boolean(erasedIslandKeys && erasedIslandKeys.size > 0);
    if (!hideSmallIslands && !hasErased) {
      return baseSil === draft.lockedSilhouette
        ? draft
        : { ...draft, lockedSilhouette: baseSil };
    }

    let islandThreshold = FALLBACK_ISLAND_AREA_THRESHOLD;
    let lakeThreshold = FALLBACK_LAKE_AREA_THRESHOLD;
    if (crop) {
      const b = crop.bbox;
      const midLatRad = (((b.minLat + b.maxLat) / 2) * Math.PI) / 180;
      const geoAreaDegSq = Math.max(
        1,
        (b.maxLon - b.minLon) *
          (b.maxLat - b.minLat) *
          Math.max(0.2, Math.cos(midLatRad)),
      );
      const svgPerDegSq = (viewBox.width * viewBox.height) / geoAreaDegSq;
      islandThreshold = SMALL_ISLAND_MIN_DEG_SQ * svgPerDegSq;
      lakeThreshold = SMALL_LAKE_MIN_DEG_SQ * svgPerDegSq;
    }

    const keptPolys: ProjectedPolygon[] = [];
    const removedPolys: ProjectedPolygon[] = [];
    const removedHoles: Point[][] = [];
    for (const poly of baseSil.landPolygons) {
      const hiddenBySize =
        hideSmallIslands && ringAbsArea(poly.outer) < islandThreshold;
      const hiddenByEraser =
        hasErased && Boolean(erasedIslandKeys?.has(islandPolygonKey(poly)));
      if (hiddenBySize || hiddenByEraser) {
        removedPolys.push(poly);
      } else {
        const nextHoles: Point[][] = [];
        for (const hole of poly.holes) {
          const holeHiddenBySize =
            hideSmallIslands && ringAbsArea(hole) < lakeThreshold;
          const holeHiddenByEraser =
            hasErased && Boolean(erasedIslandKeys?.has(holeRingKey(hole)));
          if (holeHiddenBySize || holeHiddenByEraser) {
            removedHoles.push(hole);
          } else {
            nextHoles.push(hole);
          }
        }
        keptPolys.push(
          nextHoles.length === poly.holes.length
            ? poly
            : { ...poly, holes: nextHoles },
        );
      }
    }

    const isLineInsideRemoved = (line: Point[]) => {
      if (removedPolys.length === 0 || line.length === 0) return false;
      const mid = line[Math.floor(line.length / 2)];
      const first = line[0];
      const last = line[line.length - 1];
      return removedPolys.some(
        (poly) =>
          pointInOuterRing(mid, poly.outer) ||
          pointInOuterRing(first, poly.outer) ||
          pointInOuterRing(last, poly.outer),
      );
    };

    const filteredSil: LockedSilhouetteData = {
      ...baseSil,
      landPolygons: keptPolys,
      riverLines:
        removedPolys.length > 0
          ? baseSil.riverLines?.filter((line) => !isLineInsideRemoved(line))
          : baseSil.riverLines,
      borderLines:
        removedPolys.length > 0
          ? baseSil.borderLines?.filter((line) => !isLineInsideRemoved(line))
          : baseSil.borderLines,
      admin1Lines:
        removedPolys.length > 0
          ? baseSil.admin1Lines?.filter((line) => !isLineInsideRemoved(line))
          : baseSil.admin1Lines,
    };
    // Also strip hidden/erased lake subpaths from SEA provinces (e.g. auto-filled ocean `SAA`),
    // otherwise the dark water subpath inside `SAA` renders right back on top of the land backdrop.
    let nextProvincesGeo = draft.geometry.provinces;
    if (removedHoles.length > 0 || hideSmallIslands) {
      const fmt = (n: number) => Math.round(n * 10) / 10;
      const serializePtRing = (ring: Point[]) => {
        let d = `M${fmt(ring[0].x)} ${fmt(ring[0].y)}`;
        for (let i = 1; i < ring.length; i++) {
          d += `L${fmt(ring[i].x)} ${fmt(ring[i].y)}`;
        }
        return `${d}Z`;
      };
      const ringBox = (ring: Point[]) => {
        let minX = Number.POSITIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;
        for (const p of ring) {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
        return { minX, minY, maxX, maxY };
      };
      const holeEntries = removedHoles.map((hole) => ({
        hole,
        box: ringBox(hole),
        area: ringAbsArea(hole),
      }));
      const pad = 2;
      const ringMatchesRemovedHole = (ring: Point[]) => {
        if (ring.length < 3) return false;
        const a = ringAbsArea(ring);
        const box = ringBox(ring);
        // Any small interior lake subpath baked into `SAA` at Step 1 (50m) that doesn't touch the viewport edge.
        if (hideSmallIslands && a < lakeThreshold) {
          const touchesEdge =
            box.minX <= viewBox.x + 1 ||
            box.minY <= viewBox.y + 1 ||
            box.maxX >= viewBox.x + viewBox.width - 1 ||
            box.maxY >= viewBox.y + viewBox.height - 1;
          if (!touchesEdge) return true;
        }
        if (holeEntries.length === 0) return false;
        const samples = [
          ring[0],
          ring[Math.floor(ring.length * 0.25)],
          ring[Math.floor(ring.length * 0.5)],
          ring[Math.floor(ring.length * 0.75)],
        ];
        return holeEntries.some((entry) => {
          if (a > entry.area * 2.0) return false;
          if (
            box.maxX < entry.box.minX - pad ||
            box.minX > entry.box.maxX + pad ||
            box.maxY < entry.box.minY - pad ||
            box.minY > entry.box.maxY + pad
          ) {
            return false;
          }
          return samples.some((pt) => pointInOuterRing(pt, entry.hole));
        });
      };

      let geoChanged = false;
      const updatedGeo: typeof draft.geometry.provinces = {};
      for (const [pid, geo] of Object.entries(draft.geometry.provinces)) {
        const prov = draft.nodes.provinces[pid];
        if (prov?.type !== 'SEA' || !geo?.path) {
          updatedGeo[pid] = geo;
          continue;
        }
        const rings = parseMultiPolygonPath(geo.path);
        const keptRings = rings.filter((r) => !ringMatchesRemovedHole(r));
        if (keptRings.length !== rings.length) {
          geoChanged = true;
          updatedGeo[pid] = {
            ...geo,
            path: keptRings.map(serializePtRing).join(''),
          };
        } else {
          updatedGeo[pid] = geo;
        }
      }
      if (geoChanged) nextProvincesGeo = updatedGeo;
    }

    return {
      ...draft,
      geometry:
        nextProvincesGeo === draft.geometry.provinces
          ? draft.geometry
          : { ...draft.geometry, provinces: nextProvincesGeo },
      lockedSilhouette: filteredSil,
    };
  }, [activeOverride, crop, draft, erasedIslandKeys, hideSmallIslands, viewBox]);

  return {
    displayDraft,
    resolution: activeOverride ? TARGET_RESOLUTION : (crop?.resolution ?? null),
    loading,
  };
}
