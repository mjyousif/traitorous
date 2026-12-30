import type React from 'react';
import { useEffect, useRef } from 'react';
import type { Point } from '../../../types/mapPack';
import { normalizeWheelDelta } from '../../../utils/wheelIntent';

/** Zoom per pixel of wheel delta: a 100px mouse notch steps 0.15. */
const WHEEL_ZOOM_RATE = 0.0015;
/** A pinch arrives as ctrl+wheel with deltas of 1 to 5, so it needs a higher rate. */
const PINCH_ZOOM_RATE = 0.01;
const MAX_STEP = 0.15;

type SafariGesture = Event & { scale: number };

/**
 * Wheel and pinch zoom on the Studio canvas and the two world crop canvases. Native and
 * non-passive, so the page itself never scrolls or zooms (as `useMapWheel` does for the game map).
 * Passes the pointer's client coordinates so canvases zoom toward what the user is pointing at.
 */
export function useStudioWheel(
  svgRef: React.RefObject<SVGSVGElement | null>,
  onZoomBy: (delta: number, focalClient?: Point) => void,
): void {
  const zoomByRef = useRef(onZoomBy);
  zoomByRef.current = onZoomBy;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    // Safari reports a trackpad pinch as gesture events instead of ctrl+wheel.
    let gestureScale: number | null = null;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (gestureScale !== null && e.ctrlKey) return;
      const { dy } = normalizeWheelDelta(e, window.innerHeight);
      if (dy === 0) return;
      const step = -dy * (e.ctrlKey ? PINCH_ZOOM_RATE : WHEEL_ZOOM_RATE);
      zoomByRef.current(Math.max(-MAX_STEP, Math.min(MAX_STEP, step)), {
        x: e.clientX,
        y: e.clientY,
      });
    };
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gestureScale = 1;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const { scale } = e as SafariGesture;
      if (gestureScale === null || !(scale > 0)) return;
      zoomByRef.current(scale - gestureScale);
      gestureScale = scale;
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      gestureScale = null;
    };

    svg.addEventListener('wheel', onWheel, { passive: false });
    svg.addEventListener('gesturestart', onGestureStart);
    svg.addEventListener('gesturechange', onGestureChange);
    svg.addEventListener('gestureend', onGestureEnd);
    return () => {
      svg.removeEventListener('wheel', onWheel);
      svg.removeEventListener('gesturestart', onGestureStart);
      svg.removeEventListener('gesturechange', onGestureChange);
      svg.removeEventListener('gestureend', onGestureEnd);
    };
  }, [svgRef]);
}
