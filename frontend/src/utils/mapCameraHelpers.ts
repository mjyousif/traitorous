export interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

export interface CameraBoundsOptions {
  viewBoxWidth?: number;
  viewBoxHeight?: number;
  centerX?: number;
  centerY?: number;
  minZoom?: number;
  maxZoom?: number;
  marginX?: number;
  marginY?: number;
}

export interface CameraBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export const MAP_VIEWBOX_WIDTH = 1524;
export const MAP_VIEWBOX_HEIGHT = 1357;
export const MAP_CENTER_X = 762;
export const MAP_CENTER_Y = 678;

export const MIN_ZOOM = 0.75;
export const MAX_ZOOM = 3.0;

export const DEFAULT_CAMERA: CameraState = {
  x: 0,
  y: 0,
  zoom: 1,
};

export const DEFAULT_MARGIN_X = 400;
export const DEFAULT_MARGIN_Y = 350;

/**
 * Calculates allowable camera pan bounds for a given zoom level.
 * Ensures the map cannot be panned endlessly off-screen into empty void.
 */
export function getCameraBounds(
  zoom: number,
  options?: CameraBoundsOptions,
): CameraBounds {
  const cx = options?.centerX ?? MAP_CENTER_X;
  const cy = options?.centerY ?? MAP_CENTER_Y;
  const h = options?.viewBoxHeight ?? MAP_VIEWBOX_HEIGHT;
  const marginX = options?.marginX ?? DEFAULT_MARGIN_X;
  const marginY = options?.marginY ?? DEFAULT_MARGIN_Y;

  const maxX = Math.max(0, cx * (zoom - 1) + marginX);
  const minX = -maxX;

  const maxY = Math.max(0, cy * (zoom - 1) + marginY);
  const minY = -Math.max(0, (h - cy) * (zoom - 1) + marginY);

  return { minX, maxX, minY, maxY };
}

/**
 * Clamps camera coordinates (x, y, zoom) so that the map stays within bounded limits.
 */
export function clampCamera(
  camera: CameraState,
  options?: CameraBoundsOptions,
): CameraState {
  const minZoom = options?.minZoom ?? MIN_ZOOM;
  const maxZoom = options?.maxZoom ?? MAX_ZOOM;

  const rawZoom = Number.isFinite(camera.zoom)
    ? camera.zoom
    : DEFAULT_CAMERA.zoom;
  const clampedZoom = Math.min(maxZoom, Math.max(minZoom, rawZoom));

  const bounds = getCameraBounds(clampedZoom, options);

  const rawX = Number.isFinite(camera.x) ? camera.x : DEFAULT_CAMERA.x;
  const rawY = Number.isFinite(camera.y) ? camera.y : DEFAULT_CAMERA.y;

  const clampedX = Math.min(bounds.maxX, Math.max(bounds.minX, rawX));
  const clampedY = Math.min(bounds.maxY, Math.max(bounds.minY, rawY));

  return {
    x: clampedX,
    y: clampedY,
    zoom: clampedZoom,
  };
}

/** The end of the zoom range a camera is at, or null between them. */
export type ZoomLimit = 'min' | 'max' | null;

export function getZoomLimit(
  zoom: number,
  options?: Pick<CameraBoundsOptions, 'minZoom' | 'maxZoom'>,
): ZoomLimit {
  if (zoom <= (options?.minZoom ?? MIN_ZOOM)) return 'min';
  if (zoom >= (options?.maxZoom ?? MAX_ZOOM)) return 'max';
  return null;
}

/** Phones get a higher zoom ceiling, because a piece at 3× is still only about 27px across. */
export const COMPACT_MAX_ZOOM = 6.0;

export interface Point2D {
  x: number;
  y: number;
}

/**
 * How the SVG's `viewBox` sits inside its element. The default `preserveAspectRatio`
 * ("xMidYMid meet") scales the board to fit and centres it, leaving bars on the long side.
 */
export interface ViewportFit {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export function getViewportFit(
  width: number,
  height: number,
  options?: Pick<CameraBoundsOptions, 'viewBoxWidth' | 'viewBoxHeight'>,
): ViewportFit {
  const vw = options?.viewBoxWidth ?? MAP_VIEWBOX_WIDTH;
  const vh = options?.viewBoxHeight ?? MAP_VIEWBOX_HEIGHT;
  const scale = Math.min(width / vw, height / vh) || 1;
  return {
    scale,
    offsetX: (width - vw * scale) / 2,
    offsetY: (height - vh * scale) / 2,
  };
}

/** Turns a point in element pixels (relative to its top-left corner) into viewBox units. */
export function elementPointToViewBox(
  pt: Point2D,
  width: number,
  height: number,
  options?: Pick<CameraBoundsOptions, 'viewBoxWidth' | 'viewBoxHeight'>,
): Point2D {
  const { scale, offsetX, offsetY } = getViewportFit(width, height, options);
  return { x: (pt.x - offsetX) / scale, y: (pt.y - offsetY) / scale };
}

/**
 * Changes the zoom while keeping the board point under `anchor` (in viewBox units) where it is.
 * The wheel, a pinch and the zoom buttons all use this.
 *
 * The camera group is drawn as `translate(x, y) scale(zoom)` about (MAP_CENTER_X, MAP_CENTER_Y),
 * so a board point p lands at `center + (p - center) * zoom + pan`.
 */
export function zoomAtPoint(
  camera: CameraState,
  anchor: Point2D,
  newZoom: number,
  options?: CameraBoundsOptions,
): CameraState {
  const minZoom = options?.minZoom ?? MIN_ZOOM;
  const maxZoom = options?.maxZoom ?? MAX_ZOOM;
  const cx = options?.centerX ?? MAP_CENTER_X;
  const cy = options?.centerY ?? MAP_CENTER_Y;
  const zoom = Math.min(maxZoom, Math.max(minZoom, newZoom));

  const boardX = cx + (anchor.x - cx - camera.x) / camera.zoom;
  const boardY = cy + (anchor.y - cy - camera.y) / camera.zoom;

  return clampCamera(
    {
      x: anchor.x - cx - (boardX - cx) * zoom,
      y: anchor.y - cy - (boardY - cy) * zoom,
      zoom,
    },
    options,
  );
}

/**
 * One frame of a two-finger gesture, with every point in viewBox units. The board point that
 * was under the old midpoint follows the fingers to the new midpoint, and the zoom changes by
 * how much the fingers spread apart.
 */
export function pinchStep(
  camera: CameraState,
  prev: [Point2D, Point2D],
  next: [Point2D, Point2D],
  options?: CameraBoundsOptions,
): CameraState {
  const prevDist = Math.hypot(prev[0].x - prev[1].x, prev[0].y - prev[1].y);
  const nextDist = Math.hypot(next[0].x - next[1].x, next[0].y - next[1].y);
  const ratio = prevDist > 0 && nextDist > 0 ? nextDist / prevDist : 1;

  const prevMid = {
    x: (prev[0].x + prev[1].x) / 2,
    y: (prev[0].y + prev[1].y) / 2,
  };
  const nextMid = {
    x: (next[0].x + next[1].x) / 2,
    y: (next[0].y + next[1].y) / 2,
  };

  // Move first, without clamping, so a board edge doesn't eat part of the zoom anchor.
  const moved = {
    x: camera.x + (nextMid.x - prevMid.x),
    y: camera.y + (nextMid.y - prevMid.y),
    zoom: camera.zoom,
  };
  return zoomAtPoint(moved, nextMid, camera.zoom * ratio, options);
}

/** The middle of some board points, or null for none. */
export function centreOf(points: Point2D[]): Point2D | null {
  if (points.length === 0) return null;
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
  };
}

/**
 * The starting view on a phone. A portrait screen fits the board to its width, which leaves it
 * a thin strip, so this zooms until the board fills the height instead, and centres on `focus`
 * when there is one, as far as the board's edge allows: dragging may show the desk beside the
 * board, but the map never opens on it (#988). A screen as wide as the board already fills just
 * gets the usual default.
 */
export function getPhoneDefaultCamera(
  width: number,
  height: number,
  focus: Point2D | null,
  options?: CameraBoundsOptions,
): CameraState {
  if (!(width > 0) || !(height > 0))
    return clampCamera({ ...DEFAULT_CAMERA }, options);
  const vw = options?.viewBoxWidth ?? MAP_VIEWBOX_WIDTH;
  const vh = options?.viewBoxHeight ?? MAP_VIEWBOX_HEIGHT;
  const fillHeightZoom = (height * vw) / (vh * width);
  if (fillHeightZoom <= DEFAULT_CAMERA.zoom)
    return clampCamera({ ...DEFAULT_CAMERA }, options);

  const cx = options?.centerX ?? MAP_CENTER_X;
  const cy = options?.centerY ?? MAP_CENTER_Y;
  const zoom = Number(fillHeightZoom.toFixed(3));
  const target = focus ?? { x: cx, y: cy };
  return clampCamera(
    {
      x: Math.min(
        cx * (zoom - 1),
        Math.max(-(vw - cx) * (zoom - 1), (cx - target.x) * zoom),
      ),
      // The board fills the height exactly, so only sideways panning is needed.
      y: 0,
      zoom,
    },
    options,
  );
}

/**
 * A phone's Fit: the whole board in view, edge to edge across the width and top to bottom
 * (#731). The element letterboxes the board to fit both ways, so this is the plain default.
 * The phone still starts at `getPhoneDefaultCamera`, around the player's units.
 */
export function getPhoneFitCamera(options?: CameraBoundsOptions): CameraState {
  return clampCamera({ ...DEFAULT_CAMERA }, options);
}

/**
 * The wide layout's camera limits. The sidebars float over the map, so the board can be zoomed
 * out further and panned further sideways than the whole element needs, to bring an edge out
 * from under a sidebar.
 */
export const WIDE_CAMERA_OPTIONS: CameraBoundsOptions = {
  minZoom: 0.5,
  marginX: DEFAULT_MARGIN_X + 600,
};

/**
 * The starting view on a wide screen. The map element runs under both sidebars, so this frames
 * the board in the strip between them exactly as DEFAULT_CAMERA frames it in an element that
 * narrow: same size on screen, same place. With no insets it is DEFAULT_CAMERA.
 */
export function getWideHomeCamera(
  width: number,
  height: number,
  insetLeft: number,
  insetRight: number,
  options?: CameraBoundsOptions,
): CameraState {
  const stripWidth = width - insetLeft - insetRight;
  if (!(width > 0) || !(height > 0) || !(stripWidth > 0))
    return clampCamera({ ...DEFAULT_CAMERA }, options);
  const scale = getViewportFit(width, height, options).scale;
  const stripScale = getViewportFit(stripWidth, height, options).scale;
  const ratio = stripScale / scale;
  return clampCamera(
    {
      x: (DEFAULT_CAMERA.x * stripScale + (insetLeft - insetRight) / 2) / scale,
      y: DEFAULT_CAMERA.y * ratio,
      zoom: Number((DEFAULT_CAMERA.zoom * ratio).toFixed(3)),
    },
    options,
  );
}

/** The part of the map element that isn't covered, in element pixels. */
export interface VisibleArea {
  top: number;
  bottom: number;
  left?: number;
  right?: number;
}

/**
 * Pans, without zooming, just enough for `point` to sit at least `margin` element pixels
 * inside `visible`. An axis already in range is left alone, so a point that is comfortably
 * in view doesn't move the camera at all (the same object comes back). If `visible` is
 * narrower than `2 * margin`, it falls back to the midpoint of `visible`. On a phone this
 * keeps a selected unit, and the provinces around it, clear of the docked unit bar.
 */
export function keepPointInView(
  camera: CameraState,
  point: Point2D,
  width: number,
  height: number,
  visible: VisibleArea,
  margin: number,
  options?: CameraBoundsOptions,
): CameraState {
  if (!(width > 0) || !(height > 0)) return camera;
  const { scale, offsetX, offsetY } = getViewportFit(width, height, options);
  const cx = options?.centerX ?? MAP_CENTER_X;
  const cy = options?.centerY ?? MAP_CENTER_Y;
  const screenX =
    offsetX + (cx + (point.x - cx) * camera.zoom + camera.x) * scale;
  const screenY =
    offsetY + (cy + (point.y - cy) * camera.zoom + camera.y) * scale;

  const left = visible.left ?? 0;
  const right = visible.right ?? width;
  const minX = Math.min(left + margin, (left + right) / 2);
  const maxX = Math.max(right - margin, (left + right) / 2);
  const minY = Math.min(
    visible.top + margin,
    (visible.top + visible.bottom) / 2,
  );
  const maxY = Math.max(
    visible.bottom - margin,
    (visible.top + visible.bottom) / 2,
  );

  const targetX = Math.min(maxX, Math.max(minX, screenX));
  const targetY = Math.min(maxY, Math.max(minY, screenY));
  if (targetX === screenX && targetY === screenY) return camera;

  return clampCamera(
    {
      x: camera.x + (targetX - screenX) / scale,
      y: camera.y + (targetY - screenY) / scale,
      zoom: camera.zoom,
    },
    options,
  );
}

/** The smallest tap target a piece gets on a phone, as a radius in screen pixels (44px across). */
export const MIN_TOUCH_RADIUS_PX = 22;

/**
 * Half the distance from each point to its nearest neighbour, so circles of those radii never
 * overlap. A point with no neighbour gets Infinity.
 */
export function halfNearestDistances(
  points: Record<string, Point2D>,
): Record<string, number> {
  const ids = Object.keys(points);
  const result: Record<string, number> = {};
  for (const id of ids) {
    let nearest = Infinity;
    const p = points[id];
    for (const other of ids) {
      if (other === id) continue;
      const q = points[other];
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < nearest) nearest = d;
    }
    result[id] = nearest / 2;
  }
  return result;
}

/**
 * The hit-area radius, in board units, for a piece on a phone. It grows until the piece is at
 * least `minScreenRadius` pixels across on screen (`pxPerUnit` is screen pixels per board unit at
 * the current zoom), but stops at `cap` so it never reaches into a neighbour's target. It never
 * shrinks below the style's own `baseRadius`.
 */
export function compactHitRadius(
  baseRadius: number,
  pxPerUnit: number,
  cap: number,
  minScreenRadius: number = MIN_TOUCH_RADIUS_PX,
): number {
  if (!(pxPerUnit > 0)) return baseRadius;
  return Math.max(baseRadius, Math.min(minScreenRadius / pxPerUnit, cap));
}
