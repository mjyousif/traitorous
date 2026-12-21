/**
 * The in-between cameras of a smooth zoom (#678). A button zoom or Fit Map eases from one
 * camera to the next instead of jumping.
 */
import type { CameraState } from './mapCameraHelpers';

/** How long a smooth zoom takes. Short enough that repeated clicks still feel immediate. */
export const CAMERA_TWEEN_MS = 220;

/** Quick at first, settling gently, so the map answers the click at once. */
export function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return 1 - (1 - clamped) ** 3;
}

/**
 * The camera a fraction `t` (0 to 1, already eased) of the way from `from` to `to`.
 *
 * The camera draws `screen = offset + zoom * board` on each axis. Between two cameras with
 * different zooms exactly one board point sits on the same screen point in both, the point the
 * zoom is about. Holding that point still while the zoom changes geometrically (each step scales
 * by the same factor) gives an even zoom with no sideways drift, and still ends exactly on `to`
 * even when `to` was pulled back inside the map's bounds. With equal zooms it is a plain pan.
 */
export function tweenCamera(
  from: CameraState,
  to: CameraState,
  t: number,
): CameraState {
  if (t <= 0) return from;
  if (t >= 1) return to;
  const zoomRatio = to.zoom / from.zoom;
  if (Math.abs(zoomRatio - 1) < 1e-6) {
    return {
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
      zoom: from.zoom,
    };
  }
  const zoom = from.zoom * zoomRatio ** t;
  return {
    x: axisAt(from.x, from.zoom, to.x, to.zoom, zoom),
    y: axisAt(from.y, from.zoom, to.y, to.zoom, zoom),
    zoom,
  };
}

/** One axis's offset at `zoom`, keeping the fixed point of the two cameras still. */
function axisAt(
  fromOffset: number,
  fromZoom: number,
  toOffset: number,
  toZoom: number,
  zoom: number,
): number {
  const boardPoint = (fromOffset - toOffset) / (toZoom - fromZoom);
  const screenPoint = fromOffset + fromZoom * boardPoint;
  return screenPoint - zoom * boardPoint;
}

/** Whether the player has asked their system for less motion. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
