import { useEffect, useMemo, useRef, useState } from 'react';
import type { NaturalEarthResolution } from '../../../types/mapPack';
import type { StudioDraft, StudioStage } from '../../../utils/studio/studioTypes';
import { toLockedSilhouette } from '../../../utils/studio/worldCrop/cropSource';
import { loadNaturalEarthBundle } from '../../../utils/studio/worldCrop/naturalEarthLoader';
import { buildCroppedSilhouette } from '../../../utils/studio/worldCrop/silhouetteGeometry';
import type { LockedSilhouetteData } from '../../../utils/studio/worldCrop/types';

export interface UseAutoCoastlineLodOptions {
  draft: StudioDraft;
  stage: StudioStage;
  active: boolean;
}

export interface AutoCoastlineLodResult {
  /** Draft with the 1:10m `lockedSilhouette` overlaid for display and magnetic snapping. */
  displayDraft: StudioDraft;
  resolution: NaturalEarthResolution | null;
  loading: boolean;
}

const TARGET_RESOLUTION: NaturalEarthResolution = '10m';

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
    if (!activeOverride || activeOverride.silhouette === draft.lockedSilhouette) {
      return draft;
    }
    return {
      ...draft,
      lockedSilhouette: activeOverride.silhouette,
    };
  }, [activeOverride, draft]);

  return {
    displayDraft,
    resolution: activeOverride ? TARGET_RESOLUTION : (crop?.resolution ?? null),
    loading,
  };
}
