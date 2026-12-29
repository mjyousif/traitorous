import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { MapViewBox } from '../../../types/mapPack';
import {
  type CameraBoundsOptions,
  type CameraState,
  getViewportFit,
} from '../../../utils/mapCameraHelpers';

/** One square of the look's sharp close-up pictures (`ArtLayerRef.tileSize`). */
export interface MapSquare {
  column: number;
  row: number;
  box: MapViewBox;
}

/** The board's own picture has 2 pixels to a map unit: past this it starts to look soft. */
export const CLOSE_UP_PIXELS = 2.6;
/** How long the map must lie still before its close-up is worked out. */
const SETTLE_MS = 180;

/**
 * The squares of the map on screen, the ones nearest the middle first. Empty while the board's own
 * picture is sharp enough: zoomed out, or on a screen with few pixels.
 */
export function squaresInView(
  { width, height }: { width: number; height: number },
  camera: CameraState,
  options: CameraBoundsOptions,
  bounds: MapViewBox,
  size: number,
  pixelRatio: number,
): MapSquare[] {
  const fit = getViewportFit(width, height, options);
  const scale = fit.scale * camera.zoom;
  if (!width || !height || scale * pixelRatio < CLOSE_UP_PIXELS) return [];
  const { centerX = bounds.width / 2, centerY = bounds.height / 2 } = options;
  // The camera draws a board point p at `center + (p - center) * zoom + pan`, in viewBox units.
  const toBoard = (
    pixel: number,
    offset: number,
    centre: number,
    pan: number,
  ) => centre + ((pixel - offset) / fit.scale - centre - pan) / camera.zoom;
  const left = toBoard(0, fit.offsetX, centerX, camera.x) - bounds.x;
  const right = toBoard(width, fit.offsetX, centerX, camera.x) - bounds.x;
  const top = toBoard(0, fit.offsetY, centerY, camera.y) - bounds.y;
  const bottom = toBoard(height, fit.offsetY, centerY, camera.y) - bounds.y;
  const squares: MapSquare[] = [];
  for (let row = Math.max(0, Math.floor(top / size)); ; row++) {
    if (row * size >= Math.min(bottom, bounds.height)) break;
    for (let column = Math.max(0, Math.floor(left / size)); ; column++) {
      if (column * size >= Math.min(right, bounds.width)) break;
      const x = column * size;
      const y = row * size;
      squares.push({
        column,
        row,
        box: {
          x: bounds.x + x,
          y: bounds.y + y,
          width: Math.min(size, bounds.width - x),
          height: Math.min(size, bounds.height - y),
        },
      });
    }
  }
  const away = ({ box }: MapSquare) =>
    Math.hypot(
      box.x + box.width / 2 - bounds.x - (left + right) / 2,
      box.y + box.height / 2 - bounds.y - (top + bottom) / 2,
    );
  return squares.sort((a, b) => away(a) - away(b));
}

export interface CloseViewOptions {
  svgRectRef: React.RefObject<DOMRect | null>;
  cameraRef: React.RefObject<CameraState>;
  cameraOptionsRef: React.RefObject<CameraBoundsOptions | undefined>;
}

/**
 * The close-up squares on screen, worked out once the map lies still, so a drag or a zoom renders
 * nothing. `followCamera` runs after every camera write.
 */
export function useCloseView({
  svgRectRef,
  cameraRef,
  cameraOptionsRef,
}: CloseViewOptions) {
  const { art, manifest } = useMapPack();
  const bounds = manifest.viewBox;
  const size = art.light?.kind === 'image' ? art.light.tileSize : undefined;
  const [squares, setSquares] = useState<MapSquare[]>([]);
  const timerRef = useRef<number | undefined>(undefined);

  const settle = useCallback(() => {
    const rect = svgRectRef.current;
    const next =
      size && rect
        ? squaresInView(
            rect,
            cameraRef.current,
            cameraOptionsRef.current ?? {},
            bounds,
            size,
            window.devicePixelRatio || 1,
          )
        : [];
    const names = (list: MapSquare[]) =>
      list.map(({ column, row }) => `${column}-${row}`).join();
    setSquares((now) => (names(now) === names(next) ? now : next));
  }, [svgRectRef, cameraRef, cameraOptionsRef, bounds, size]);

  const settleRef = useRef(settle);
  settleRef.current = settle;
  const followCamera = useCallback(() => {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => settleRef.current(), SETTLE_MS);
  }, []);

  // Also when the look changes, since the new one may have no close-ups.
  useEffect(() => {
    followCamera();
    return () => window.clearTimeout(timerRef.current);
  }, [followCamera, settle]);

  return { squares, followCamera };
}
