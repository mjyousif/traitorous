import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import type { MapViewBox } from '../../../types/mapPack';
import {
  type CameraBoundsOptions,
  type CameraState,
  DEFAULT_CAMERA,
  getViewportFit,
} from '../../../utils/mapCameraHelpers';

/** Extra SVG margin on each side of the WebKit GPU stage (matches `.camera-stage` in GameMap.module.css). */
export const CAMERA_OVERSCAN = 0.3;

/** How long after the last pan/zoom frame before the settled SVG transform is re-rasterized. */
export const SETTLE_BAKE_MS = 140;

/**
 * True on Safari / WebKit (macOS Safari and iOS WebKit browsers), where inner SVG `<g>` elements
 * are not promoted to GPU CoreAnimation layers even with `will-change: transform`. Chrome and
 * Firefox composite/tile-cache `<g>` natively and keep the direct `<g>` path.
 */
export function isWebKitStageBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return (
    /AppleWebKit/i.test(ua) &&
    !/Chrome|Chromium|Edg|OPR|Firefox|jsdom/i.test(ua)
  );
}

/** Expands a map's viewBox by `CAMERA_OVERSCAN` on each side so a 160% stage renders at the exact 1× scale. */
export function overscanViewBoxString(vb: MapViewBox): string {
  const padW = vb.width * CAMERA_OVERSCAN;
  const padH = vb.height * CAMERA_OVERSCAN;
  const factor = 1 + 2 * CAMERA_OVERSCAN;
  return `${vb.x - padW} ${vb.y - padH} ${vb.width * factor} ${vb.height * factor}`;
}

export interface UseCameraStageOptions {
  svgRef: React.RefObject<HTMLElement | SVGElement | null>;
  svgRectRef: React.RefObject<DOMRect | null>;
  cameraStageRef?: React.RefObject<HTMLElement | null>;
  cameraGroupRef: React.RefObject<HTMLElement | SVGElement | null>;
  cameraRef: React.RefObject<CameraState>;
  cameraOptionsRef: React.RefObject<CameraBoundsOptions | undefined>;
  centerX: number;
  centerY: number;
  onCameraSyncRef: React.RefObject<() => void>;
  /** Called whenever a settled camera transform is baked into the SVG `<g>`. */
  onBakeRef?: React.RefObject<() => void>;
}

/**
 * Two-tier map camera DOM writer (used on Safari/WebKit when `cameraStageRef` is mounted):
 * - At `zoom <= 1`, the inner `<g>` stays baked at `DEFAULT_CAMERA` (whole board in view) and all
 *   pan/zoom runs purely on the GPU HTML stage with zero SVG repaints.
 * - At `zoom > 1`, live motion updates only the delta on the GPU HTML stage (`translate3d` +
 *   `scale`); once motion settles (or if a long zoomed drag/zoom-out reaches the 30% overscan
 *   margin), `bakeCamera` commits the exact transform to `<g>` and resets the stage to identity
 *   for native Retina vector sharpness.
 * - On Chrome/Firefox (`cameraStageRef` unmounted), writes directly to `<g>` as before.
 */
export function useCameraStage({
  svgRef,
  svgRectRef,
  cameraStageRef,
  cameraGroupRef,
  cameraRef,
  cameraOptionsRef,
  centerX,
  centerY,
  onCameraSyncRef,
  onBakeRef,
}: UseCameraStageOptions) {
  const bakedCameraRef = useRef<CameraState>({ ...DEFAULT_CAMERA });
  const settleBakeTimerRef = useRef<number | null>(null);

  const getStageMetrics = useCallback(() => {
    const rect = svgRectRef.current ?? svgRef.current?.getBoundingClientRect();
    const W = rect?.width || 980;
    const H = rect?.height || 860;
    const { scale, offsetX, offsetY } = getViewportFit(
      W,
      H,
      cameraOptionsRef.current,
    );
    const ox = offsetX + centerX * scale;
    const oy = offsetY + centerY * scale;
    return { W, H, scale, ox, oy };
  }, [svgRef, svgRectRef, cameraOptionsRef, centerX, centerY]);

  const applyStageDelta = useCallback(
    (
      stage: HTMLElement,
      cur: CameraState,
      baked: CameraState,
      metrics: { W: number; H: number; scale: number; ox: number; oy: number },
    ) => {
      const dz = cur.zoom / baked.zoom;
      const dxPx = (cur.x - baked.x * dz) * metrics.scale;
      const dyPx = (cur.y - baked.y * dz) * metrics.scale;
      stage.style.transformOrigin = `${metrics.W * CAMERA_OVERSCAN + metrics.ox}px ${metrics.H * CAMERA_OVERSCAN + metrics.oy}px`;
      stage.style.transform = `translate3d(${dxPx}px, ${dyPx}px, 0) scale(${dz})`;
    },
    [],
  );

  const bakeCamera = useCallback(() => {
    if (settleBakeTimerRef.current !== null) {
      window.clearTimeout(settleBakeTimerRef.current);
      settleBakeTimerRef.current = null;
    }
    const cur = cameraRef.current;
    const stage = cameraStageRef?.current;
    if (!stage) {
      bakedCameraRef.current = { ...cur };
      if (cameraGroupRef.current) {
        cameraGroupRef.current.setAttribute(
          'transform',
          `translate(${cur.x}, ${cur.y}) scale(${cur.zoom})`,
        );
      }
      onCameraSyncRef.current();
      onBakeRef?.current();
      return;
    }

    // At zoom <= 1, the entire board fits in the 1× SVG without upscaling, so keep `<g>` baked
    // at DEFAULT_CAMERA and let the GPU stage handle all pan/zoom-out with zero SVG repaints.
    const nextBaked: CameraState =
      cur.zoom <= 1 ? { ...DEFAULT_CAMERA } : { ...cur };
    const prevBaked = bakedCameraRef.current;
    const bakedChanged =
      prevBaked.x !== nextBaked.x ||
      prevBaked.y !== nextBaked.y ||
      prevBaked.zoom !== nextBaked.zoom;
    bakedCameraRef.current = nextBaked;
    if (bakedChanged && cameraGroupRef.current) {
      cameraGroupRef.current.setAttribute(
        'transform',
        `translate(${nextBaked.x}, ${nextBaked.y}) scale(${nextBaked.zoom})`,
      );
    }
    applyStageDelta(stage, cur, nextBaked, getStageMetrics());
    onCameraSyncRef.current();
    onBakeRef?.current();
  }, [
    cameraRef,
    cameraGroupRef,
    cameraStageRef,
    getStageMetrics,
    applyStageDelta,
    onCameraSyncRef,
    onBakeRef,
  ]);

  const syncCameraDOM = useCallback(() => {
    const stage = cameraStageRef?.current;
    if (!stage) {
      const { x, y, zoom: z } = cameraRef.current;
      bakedCameraRef.current = { x, y, zoom: z };
      if (cameraGroupRef.current) {
        cameraGroupRef.current.setAttribute(
          'transform',
          `translate(${x}, ${y}) scale(${z})`,
        );
      }
      onCameraSyncRef.current();
      return;
    }

    const cur = cameraRef.current;
    const baked = bakedCameraRef.current;
    const metrics = getStageMetrics();
    const { W, H, scale, ox, oy } = metrics;
    const dz = cur.zoom / baked.zoom;
    const dxPx = (cur.x - baked.x * dz) * scale;
    const dyPx = (cur.y - baked.y * dz) * scale;

    const bakedAtHome = baked.zoom <= 1 && baked.x === 0 && baked.y === 0;
    if (!bakedAtHome) {
      const leftEdge = ox + (-W * CAMERA_OVERSCAN - ox) * dz + dxPx;
      const rightEdge = ox + (W * (1 + CAMERA_OVERSCAN) - ox) * dz + dxPx;
      const topEdge = oy + (-H * CAMERA_OVERSCAN - oy) * dz + dyPx;
      const bottomEdge = oy + (H * (1 + CAMERA_OVERSCAN) - oy) * dz + dyPx;
      if (leftEdge > 0 || rightEdge < W || topEdge > 0 || bottomEdge < H) {
        bakeCamera();
        return;
      }
    }

    stage.style.transformOrigin = `${W * CAMERA_OVERSCAN + ox}px ${H * CAMERA_OVERSCAN + oy}px`;
    stage.style.transform = `translate3d(${dxPx}px, ${dyPx}px, 0) scale(${dz})`;
    onCameraSyncRef.current();

    if (settleBakeTimerRef.current !== null) {
      window.clearTimeout(settleBakeTimerRef.current);
    }
    // Only schedule a re-rasterize bake when zoomed in (or returning from a zoomed-in bake).
    if (cur.zoom > 1 || !bakedAtHome) {
      settleBakeTimerRef.current = window.setTimeout(() => {
        settleBakeTimerRef.current = null;
        bakeCamera();
      }, SETTLE_BAKE_MS);
    } else {
      onBakeRef?.current();
    }
  }, [
    cameraRef,
    cameraGroupRef,
    cameraStageRef,
    getStageMetrics,
    bakeCamera,
    onCameraSyncRef,
    onBakeRef,
  ]);

  useEffect(() => {
    return () => {
      if (settleBakeTimerRef.current !== null) {
        window.clearTimeout(settleBakeTimerRef.current);
      }
    };
  }, []);

  return { bakedCameraRef, bakeCamera, syncCameraDOM };
}
