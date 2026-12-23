import type React from 'react';
import { useEffect } from 'react';
import type { Point } from '../../../types/mapPack';
import {
  type CameraBoundsOptions,
  type CameraState,
  clampCamera,
  getViewportFit,
  zoomAtPoint,
} from '../../../utils/mapCameraHelpers';
import { classifyWheel, type ScrollAction } from '../../../utils/wheelIntent';

export interface UseMapWheelOptions {
  svgRef: React.RefObject<HTMLElement | SVGElement | null>;
  svgRectRef: React.RefObject<DOMRect | null>;
  cameraRef: React.RefObject<CameraState>;
  cameraOptionsRef: React.RefObject<CameraBoundsOptions | undefined>;
  scrollActionRef: React.RefObject<ScrollAction>;
  clientToViewBox: (pt: Point) => Point;
  scheduleCameraSync: () => void;
  cancelTween: () => void;
}

type SafariGesture = Event & {
  scale: number;
  clientX: number;
  clientY: number;
};

/**
 * Wheel and trackpad input on the map SVG: a pinch (ctrl+wheel or Safari gesture events) zooms
 * about the cursor, a trackpad scroll pans, and a mouse notch zooms (`classifyWheel`). Native
 * and non-passive so the page itself never scrolls or zooms.
 */
export function useMapWheel({
  svgRef,
  svgRectRef,
  cameraRef,
  cameraOptionsRef,
  scrollActionRef,
  clientToViewBox,
  scheduleCameraSync,
  cancelTween,
}: UseMapWheelOptions): void {
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    // Safari reports a trackpad pinch as gesture events; only one path may act on a gesture.
    let gestureScale: number | null = null;

    const zoomBy = (factor: number, clientX: number, clientY: number) => {
      cancelTween();
      const current = cameraRef.current;
      // No rounding before the comparison: a pinch's tiny steps must add up.
      const next = zoomAtPoint(
        current,
        clientToViewBox({ x: clientX, y: clientY }),
        current.zoom * factor,
        cameraOptionsRef.current,
      );
      if (
        next.zoom === current.zoom &&
        next.x === current.x &&
        next.y === current.y
      ) {
        return;
      }
      cameraRef.current = next;
      scheduleCameraSync();
    };

    const panBy = (dx: number, dy: number) => {
      cancelTween();
      const rect = svgRectRef.current ?? svgEl.getBoundingClientRect();
      const { scale } = getViewportFit(
        rect.width || 980,
        rect.height || 860,
        cameraOptionsRef.current,
      );
      const current = cameraRef.current;
      const next = clampCamera(
        {
          x: current.x - dx / scale,
          y: current.y - dy / scale,
          zoom: current.zoom,
        },
        cameraOptionsRef.current,
      );
      if (next.x === current.x && next.y === current.y) return;
      cameraRef.current = next;
      scheduleCameraSync();
    };

    const onWheel = (raw: Event) => {
      const e = raw as WheelEvent;
      e.preventDefault();
      if (gestureScale !== null && e.ctrlKey) return;
      const intent = classifyWheel(
        e,
        scrollActionRef.current,
        svgRectRef.current?.height || window.innerHeight,
      );
      if (intent.kind === 'pan') panBy(intent.dx, intent.dy);
      else zoomBy(intent.factor, e.clientX, e.clientY);
    };

    const onGestureStart = (e: Event) => {
      e.preventDefault();
      cancelTween();
      gestureScale = 1;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as SafariGesture;
      if (gestureScale === null || !(g.scale > 0)) return;
      const factor = g.scale / gestureScale;
      gestureScale = g.scale;
      zoomBy(factor, g.clientX, g.clientY);
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      gestureScale = null;
    };

    svgEl.addEventListener('wheel', onWheel, { passive: false });
    svgEl.addEventListener('gesturestart', onGestureStart);
    svgEl.addEventListener('gesturechange', onGestureChange);
    svgEl.addEventListener('gestureend', onGestureEnd);
    return () => {
      svgEl.removeEventListener('wheel', onWheel);
      svgEl.removeEventListener('gesturestart', onGestureStart);
      svgEl.removeEventListener('gesturechange', onGestureChange);
      svgEl.removeEventListener('gestureend', onGestureEnd);
    };
  }, [
    svgRef,
    svgRectRef,
    cameraRef,
    cameraOptionsRef,
    scrollActionRef,
    clientToViewBox,
    scheduleCameraSync,
    cancelTween,
  ]);
}
