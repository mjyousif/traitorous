import { DEFAULT_MAP_ID } from '../../../map/mapPackLoader';
import type { Point } from '../../../types/mapPack';

/**
 * Override target point for very short hops where the standard unit center leaves the arrow hidden.
 * The fixed point was measured on the built-in Europe map only, so other maps keep their own point.
 */
export function resolveMoveTargetPoint(
  mapId: string,
  fromProv: string,
  targetProv: string,
  defaultPoint: Point,
  /** The scale the arrow is drawn at (`useScaledOrders`), for the fixed point below. */
  scale = 1,
): Point {
  if (mapId === DEFAULT_MAP_ID && fromProv === 'BEL' && targetProv === 'HOL') {
    return { x: 544 / scale, y: 720 / scale };
  }
  return defaultPoint;
}

interface CurvePoints {
  start: Point;
  control: Point;
  end: Point;
  mid: Point;
}

function quadraticCurvePoints(
  p1: Point,
  p2: Point,
  curvature: number,
  insetScale: number,
): CurvePoints {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy) || 1;
  const shrink = Math.min(26 * insetScale, dist * 0.22);
  const startShrink = Math.min(18 * insetScale, dist * 0.15);
  const sx = p1.x + (dx / dist) * startShrink;
  const sy = p1.y + (dy / dist) * startShrink;
  const ex = p2.x - (dx / dist) * shrink;
  const ey = p2.y - (dy / dist) * shrink;

  const mx = (sx + ex) / 2;
  const my = (sy + ey) / 2;
  const nx = -dy / dist;
  const ny = dx / dist;
  const offset = dist * curvature;
  const cx = mx + nx * offset;
  const cy = my + ny * offset;

  const qx = 0.25 * sx + 0.5 * cx + 0.25 * ex;
  const qy = 0.25 * sy + 0.5 * cy + 0.25 * ey;

  return {
    start: { x: sx, y: sy },
    control: { x: cx, y: cy },
    end: { x: ex, y: ey },
    mid: { x: qx, y: qy },
  };
}

const fmt = (p: Point) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;

function curvePath(start: Point, control: Point, end: Point): string {
  return `M ${fmt(start)} Q ${fmt(control)} ${fmt(end)}`;
}

export function computeQuadraticCurve(
  p1: Point,
  p2: Point,
  curvature = 0.14,
  insetScale = 1,
): { path: string; mid: Point } {
  const { start, control, end, mid } = quadraticCurvePoints(
    p1,
    p2,
    curvature,
    insetScale,
  );
  return { path: curvePath(start, control, end), mid };
}

/** Arrowhead proportions, in multiples of the shaft's stroke width. */
const HEAD_LENGTH = 5;
const HEAD_HALF_WIDTH = 2.1;
/** How far the notch in the head's back cuts in toward the tip. */
const HEAD_NOTCH = 1.2;
/** How far the tip reaches past the end of the plain curve. */
const TIP_AHEAD = 1.1;
/** How far back from the tip the shaft stops, so its round cap and halo stay inside the head. */
const SHAFT_STOP = 2.2;

/**
 * A curved order arrow: the shaft and an arrowhead polygon sized to the shaft's stroke width.
 * The shaft stops inside the head (where the head is still wider than the shaft and its halo),
 * so no line sticks out past the head, and the head can be filled with the shaft's own colour.
 * `mid` is the same as {@link computeQuadraticCurve}'s, so badges line up with move midpoints.
 */
export function computeArrow(
  p1: Point,
  p2: Point,
  strokeWidth: number,
  curvature = 0.14,
  insetScale = 1,
): { path: string; head: string; mid: Point } {
  const { start, control, end, mid } = quadraticCurvePoints(
    p1,
    p2,
    curvature,
    insetScale,
  );
  let ux = end.x - control.x;
  let uy = end.y - control.y;
  let len = Math.hypot(ux, uy);
  if (len < 1e-6) {
    ux = end.x - start.x;
    uy = end.y - start.y;
    len = Math.hypot(ux, uy) || 1;
  }
  ux /= len;
  uy /= len;
  // Perpendicular to the direction of travel.
  const nx = -uy;
  const ny = ux;
  const sw = strokeWidth;
  const along = (from: Point, d: number): Point => ({
    x: from.x + ux * d,
    y: from.y + uy * d,
  });

  const tip = along(end, TIP_AHEAD * sw);
  const shaftEnd = along(tip, -SHAFT_STOP * sw);
  const back = along(tip, -HEAD_LENGTH * sw);
  const notch = along(tip, -(HEAD_LENGTH - HEAD_NOTCH) * sw);
  const halfWidth = HEAD_HALF_WIDTH * sw;
  const left = { x: back.x + nx * halfWidth, y: back.y + ny * halfWidth };
  const right = { x: back.x - nx * halfWidth, y: back.y - ny * halfWidth };

  return {
    path: curvePath(start, control, shaftEnd),
    head: [tip, left, notch, right].map(fmt).join(' '),
    mid,
  };
}
