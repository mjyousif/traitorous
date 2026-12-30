import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type AutoSkinId,
  needsProceduralSkinArt,
} from '../../../map/autoMapSkins';
import { resolveSkin } from '../../../map/mapSkins';
import {
  clearProceduralSkinCache,
  deleteProceduralSkinCacheKey,
  type ProceduralSkinArtSet,
  synthesizeProceduralSkinArt,
} from '../../../map/studioSkinBaker';
import type { StudioDraft } from '../../../utils/studio/studioTypes';

const SETTLE_MS = 180;

function fnv1aUpdate(hash: number, str: string): number {
  let h = hash >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function hashGeometryAndTypes(draft: StudioDraft): string {
  let h = 2166136261;
  for (const id of Object.keys(draft.geometry.provinces).sort()) {
    h = fnv1aUpdate(h, id);
    h = fnv1aUpdate(h, draft.nodes.provinces[id]?.type ?? '');
    h = fnv1aUpdate(h, draft.geometry.provinces[id]?.path ?? '');
  }
  for (const shape of draft.geometry.impassableShapes) {
    h = fnv1aUpdate(h, shape.id);
    h = fnv1aUpdate(h, shape.geometry);
    h = fnv1aUpdate(h, shape.transform ?? '');
  }
  return h.toString(36);
}

export interface StudioPreviewArtState {
  art: ProceduralSkinArtSet | null;
  /** The skin id that matches `art` so theme and raster/SVG swap atomically. */
  appliedSkinId: string | null;
  baking: boolean;
  initialBaking: boolean;
}

/**
 * Debounced in-browser synthesis of procedural skin art (`background`, `light`, `borders`,
 * `foreground`) for the active preview look in Map Studio.
 */
export function useStudioPreviewArt(
  draft: StudioDraft,
  previewSkinId: string | null,
): StudioPreviewArtState {
  const skin = resolveSkin(draft.manifest, previewSkinId);
  const needsArt = needsProceduralSkinArt(skin, draft.manifest.layers.art);
  const skinId = skin?.id ?? null;
  const geometryHash = useMemo(
    () => (needsArt ? hashGeometryAndTypes(draft) : ''),
    [needsArt, draft.geometry, draft.nodes.provinces],
  );
  const cacheKey =
    needsArt && skinId
      ? `${draft.manifest.id}:studio:${skinId}:${geometryHash}:${draft.manifest.viewBox.width}x${draft.manifest.viewBox.height}`
      : null;

  const [art, setArt] = useState<{
    mapId: string;
    skinId: string;
    key: string;
    set: ProceduralSkinArtSet;
  } | null>(null);
  const shownKeyRef = useRef<string | null>(null);
  const renderedMapIdRef = useRef<string | null>(null);

  if (!needsArt) {
    renderedMapIdRef.current = draft.manifest.id;
  }

  useEffect(() => {
    if (!cacheKey || !skinId) {
      if (shownKeyRef.current) {
        deleteProceduralSkinCacheKey(shownKeyRef.current);
        shownKeyRef.current = null;
      }
      setArt(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void synthesizeProceduralSkinArt(
        skinId as Exclude<AutoSkinId, 'classic'>,
        draft.manifest,
        draft.nodes,
        draft.geometry,
        cacheKey,
      ).then((set) => {
        if (cancelled) return;
        const prevKey = shownKeyRef.current;
        shownKeyRef.current = cacheKey;
        renderedMapIdRef.current = draft.manifest.id;
        setArt({ mapId: draft.manifest.id, skinId, key: cacheKey, set });
        if (prevKey && prevKey !== cacheKey) {
          deleteProceduralSkinCacheKey(prevKey);
        }
      });
    }, SETTLE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cacheKey, skinId, draft.manifest, draft.nodes, draft.geometry]);

  useEffect(() => {
    const id = `${draft.manifest.id}:studio`;
    return () => {
      shownKeyRef.current = null;
      clearProceduralSkinCache(id);
    };
  }, [draft.manifest.id]);

  if (!needsArt) {
    return {
      art: null,
      appliedSkinId: skinId,
      baking: false,
      initialBaking: false,
    };
  }
  const hasCurrentMapArt = art !== null && art.mapId === draft.manifest.id;
  const hasRenderedCurrentMap = renderedMapIdRef.current === draft.manifest.id;
  return {
    art: hasCurrentMapArt ? art.set : null,
    // Keep Classic visible while a baked style renders after switching away from Classic.
    appliedSkinId: hasCurrentMapArt
      ? art.skinId
      : hasRenderedCurrentMap
        ? 'classic'
        : skinId,
    baking: !hasCurrentMapArt || art.key !== cacheKey,
    initialBaking: !hasRenderedCurrentMap && !hasCurrentMapArt,
  };
}
