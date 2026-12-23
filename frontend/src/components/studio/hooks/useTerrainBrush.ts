import { useCallback, useRef, useState } from 'react';
import type { MapViewBox, Point } from '../../../types/mapPack';
import type {
  StudioDraft,
  TerrainBrushMode,
} from '../../../utils/studio/studioTypes';
import {
  createTerrainMask,
  paintTerrainStroke,
  rasterizeGeometryToMask,
  rasterizeSilhouetteToMask,
  renderMaskPreviewDataUrl,
  type TerrainMaskGrid,
} from '../../../utils/studio/terrainMask';

function brushValueFor(mode: TerrainBrushMode) {
  if (mode === 'land') return 1 as const;
  if (mode === 'impassable') return 2 as const;
  return 0 as const;
}

export function useTerrainBrush(triggerToast?: (msg: string) => void) {
  const [terrainMask, setTerrainMask] = useState<TerrainMaskGrid | null>(null);
  const [maskPreviewUrl, setMaskPreviewUrl] = useState<string | null>(null);
  const [brushMode, setBrushMode] = useState<TerrainBrushMode>('none');
  const [brushRadius, setBrushRadius] = useState(36);
  const [showMaskOverlay, setShowMaskOverlay] = useState(true);
  const lastPtRef = useRef<Point | null>(null);

  const applyMask = useCallback((next: TerrainMaskGrid) => {
    setTerrainMask(next);
    setMaskPreviewUrl(renderMaskPreviewDataUrl(next));
  }, []);

  const initFromGeometry = useCallback(
    (draft: StudioDraft): TerrainMaskGrid => {
      const next = rasterizeGeometryToMask(
        draft.nodes,
        draft.geometry,
        draft.manifest.viewBox,
      );
      applyMask(next);
      return next;
    },
    [applyMask],
  );

  const clearMask = useCallback(
    (draft: StudioDraft, fillClass: 0 | 1 | 2 = 0) => {
      const next = createTerrainMask(draft.manifest.viewBox, fillClass);
      applyMask(next);
    },
    [applyMask],
  );

  const loadSilhouetteFile = useCallback(
    async (file: File, viewBox: MapViewBox) => {
      try {
        const lower = file.name.toLowerCase();
        const isSvg = lower.endsWith('.svg') || file.type === 'image/svg+xml';
        const src: File | string = isSvg ? await file.text() : file;
        const next = await rasterizeSilhouetteToMask(src, viewBox);
        applyMask(next);
        setShowMaskOverlay(true);
        triggerToast?.(`Loaded terrain silhouette '${file.name}'.`);
      } catch (err) {
        triggerToast?.(
          err instanceof Error ? err.message : 'Failed to read silhouette.',
        );
      }
    },
    [applyMask, triggerToast],
  );

  const loadSilhouetteSvg = useCallback(
    async (svgText: string, viewBox: MapViewBox) => {
      try {
        const next = await rasterizeSilhouetteToMask(svgText, viewBox);
        applyMask(next);
        setShowMaskOverlay(true);
        triggerToast?.('Loaded pasted SVG silhouette mask.');
      } catch (err) {
        triggerToast?.(
          err instanceof Error ? err.message : 'Invalid SVG silhouette.',
        );
      }
    },
    [applyMask, triggerToast],
  );

  const beginStroke = useCallback(
    (pt: Point, draft: StudioDraft) => {
      if (brushMode === 'none') return;
      const base =
        terrainMask ??
        rasterizeGeometryToMask(
          draft.nodes,
          draft.geometry,
          draft.manifest.viewBox,
        );
      const next = paintTerrainStroke(
        base,
        pt,
        pt,
        brushRadius,
        brushValueFor(brushMode),
      );
      lastPtRef.current = pt;
      applyMask(next);
    },
    [applyMask, brushMode, brushRadius, terrainMask],
  );

  const continueStroke = useCallback(
    (pt: Point) => {
      if (brushMode === 'none' || !lastPtRef.current || !terrainMask) return;
      const next = paintTerrainStroke(
        terrainMask,
        lastPtRef.current,
        pt,
        brushRadius,
        brushValueFor(brushMode),
      );
      lastPtRef.current = pt;
      applyMask(next);
    },
    [applyMask, brushMode, brushRadius, terrainMask],
  );

  const endStroke = useCallback(() => {
    lastPtRef.current = null;
  }, []);

  return {
    terrainMask,
    maskPreviewUrl,
    brushMode,
    setBrushMode,
    brushRadius,
    setBrushRadius,
    showMaskOverlay,
    setShowMaskOverlay,
    applyMask,
    initFromGeometry,
    clearMask,
    loadSilhouetteFile,
    loadSilhouetteSvg,
    beginStroke,
    continueStroke,
    endStroke,
  };
}

export type TerrainBrushController = ReturnType<typeof useTerrainBrush>;
