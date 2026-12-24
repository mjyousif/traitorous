import type React from 'react';
import { useEffect, useRef } from 'react';
import type { CameraState } from '../../../utils/mapCameraHelpers';

/** How long the map's size must stay still before the camera is framed again for it. */
export const REHOME_SETTLE_MS = 150;

export interface RehomeOnResizeOptions {
  svgRef: React.RefObject<HTMLElement | SVGElement | null>;
  cameraRef: React.RefObject<CameraState>;
  /** The home camera last applied. The camera is at home while it still equals this. */
  homeCameraRef: React.RefObject<CameraState | null>;
  jumpHome: () => void;
  compact: boolean;
}

/**
 * Frames the board again once the map's own size settles (a resized window, a rotated phone),
 * but only while the camera is still at home: a view the player chose is never taken away
 * (#975). Collapsing a sidebar leaves the map's size alone, so it never moves the camera (#272).
 * On a phone only a new width counts: raising the order sheet, the keyboard and the browser's own
 * bars all change the height, and must not move the board.
 */
export function useRehomeOnResize({
  svgRef,
  cameraRef,
  homeCameraRef,
  jumpHome,
  compact,
}: RehomeOnResizeOptions): void {
  const jumpHomeRef = useRef(jumpHome);
  jumpHomeRef.current = jumpHome;

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const readSize = () => {
      const { width, height } = svgEl.getBoundingClientRect();
      return { width, height };
    };
    let framed = readSize();
    let timer: number | null = null;

    const settle = () => {
      timer = null;
      const size = readSize();
      if (!(size.width > 0) || !(size.height > 0)) return;
      const resized =
        size.width !== framed.width ||
        (!compact && size.height !== framed.height);
      framed = size;
      if (!resized) return;
      const home = homeCameraRef.current;
      const current = cameraRef.current;
      if (
        home?.x === current.x &&
        home.y === current.y &&
        home.zoom === current.zoom
      )
        jumpHomeRef.current();
    };
    const schedule = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(settle, REHOME_SETTLE_MS);
    };

    window.addEventListener('resize', schedule);
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(schedule);
    observer?.observe(svgEl);
    return () => {
      window.removeEventListener('resize', schedule);
      observer?.disconnect();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [svgRef, cameraRef, homeCameraRef, compact]);
}
