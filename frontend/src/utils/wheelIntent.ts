/** What a two-finger scroll does on the map (Display Settings): guess, always zoom, or always pan. */
export type ScrollAction = 'auto' | 'zoom' | 'pan';

/** What one wheel event asks the camera to do: zoom by a factor, or pan by screen pixels. */
export type WheelIntent =
  | { kind: 'zoom'; factor: number }
  | { kind: 'pan'; dx: number; dy: number };

/** The parts of a `WheelEvent` the camera reads. */
export type WheelInput = Pick<
  WheelEvent,
  'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey'
>;

const DOM_DELTA_LINE = 1;
const DOM_DELTA_PAGE = 2;
/** A line of scrolling, in pixels, for browsers that report lines (Firefox on some systems). */
const LINE_PX = 16;

/** A mouse wheel notch's zoom per pixel of delta: about 13% per 100px notch. */
const WHEEL_ZOOM_RATE = 0.0014;
/**
 * A pinch's zoom per pixel of delta. macOS reports a pinch as ctrl+wheel with deltas of 1 to 5,
 * so it needs a far higher rate than a mouse notch to feel like the fingers.
 */
const PINCH_ZOOM_RATE = 0.01;
/** The most one event may zoom, so a burst of large deltas cannot jump the camera. */
const MAX_STEP = 1.5;

/**
 * A mouse notch sends a whole delta of about 100px (or lines); a trackpad sends a stream of
 * small, often fractional, deltas and usually some sideways movement. This is a heuristic, which
 * is why players can pin the behaviour in Display Settings.
 */
const TRACKPAD_MAX_DELTA = 40;

/** The event's movement in pixels, whatever unit the browser reported it in. */
export function normaliseWheelDelta(
  e: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode'>,
  pageHeight: number,
): { dx: number; dy: number } {
  const unit =
    e.deltaMode === DOM_DELTA_LINE
      ? LINE_PX
      : e.deltaMode === DOM_DELTA_PAGE
        ? pageHeight
        : 1;
  return { dx: e.deltaX * unit, dy: e.deltaY * unit };
}

/** Whether a non-pinch wheel event looks like a trackpad's two-finger scroll. */
export function looksLikeTrackpad(e: WheelInput): boolean {
  if (e.deltaMode !== 0) return false;
  if (e.deltaX !== 0) return true;
  const dy = Math.abs(e.deltaY);
  return dy > 0 && (dy < TRACKPAD_MAX_DELTA || !Number.isInteger(e.deltaY));
}

const clampStep = (factor: number) =>
  Math.min(MAX_STEP, Math.max(1 / MAX_STEP, factor));

/**
 * What a wheel event means on the map. A pinch (or ctrl+wheel) always zooms, at a rate suited to
 * a trackpad. Otherwise the player's Scroll setting decides; under `auto` a trackpad scroll pans
 * and a mouse notch zooms.
 */
export function classifyWheel(
  e: WheelInput,
  scrollAction: ScrollAction,
  pageHeight = 800,
): WheelIntent {
  const { dx, dy } = normaliseWheelDelta(e, pageHeight);
  if (e.ctrlKey) {
    return { kind: 'zoom', factor: clampStep(Math.exp(-dy * PINCH_ZOOM_RATE)) };
  }
  const pan =
    scrollAction === 'pan' || (scrollAction === 'auto' && looksLikeTrackpad(e));
  if (pan) return { kind: 'pan', dx, dy };
  return { kind: 'zoom', factor: clampStep(Math.exp(-dy * WHEEL_ZOOM_RATE)) };
}
