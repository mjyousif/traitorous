import type { Point } from '../../../../types/mapPack';
import { UNIT_MARKERS } from '../units/markers';

/**
 * The pieces of order arrows that the themes' own pieces draw differently. Frutiger Aero's
 * bubbles are clear, so its arrows start at a glass bead on the bubble's edge and run as
 * glass tubes, and its supports are chains of small bubbles. Both themes start a support at
 * the piece's edge rather than its middle, so the line never shows through or across it.
 */

/** Where a line from `from` towards `to` leaves a piece at `from`, as a move arrow does. */
export function edgeStart(from: Point, to: Point, arrowScale: number): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  const inset = Math.min(18 * arrowScale, dist * 0.15);
  return { x: from.x + (dx / dist) * inset, y: from.y + (dy / dist) * inset };
}

/** Where a line from `from` towards `to` reaches a piece standing at `to`. */
export function edgeEnd(from: Point, to: Point, arrowScale: number): Point {
  return edgeStart(to, from, arrowScale);
}

/** The first point of an `M x,y ...` path. */
export function pathStart(path: string): Point | null {
  const match = /^M\s*(-?[\d.]+)[ ,](-?[\d.]+)/.exec(path);
  return match ? { x: Number(match[1]), y: Number(match[2]) } : null;
}

/**
 * A move as a glass tube: a white edge, the colour inside it a little clear, and a white
 * glint down its middle, with a glass bead where it leaves the bubble. The head is solid
 * and drawn last, so no part of the tube shows through it. A `faint` tube is a move that
 * is only projected (a support for a move nobody has ordered).
 */
export function GlassTube({
  path,
  head,
  start,
  color,
  width,
  dashArray,
  faint = false,
}: {
  path: string;
  head: string;
  start: Point | null;
  color: string;
  width: number;
  dashArray?: string;
  faint?: boolean;
}) {
  return (
    <g data-arrow-look="glass" opacity={faint ? 0.7 : undefined}>
      <path
        d={path}
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.9"
        strokeWidth={width + 2.6}
        strokeDasharray={dashArray}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polygon
        points={head}
        fill="#ffffff"
        stroke="#ffffff"
        strokeWidth="2.6"
        strokeLinejoin="round"
        opacity="0.9"
      />
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeOpacity="0.72"
        strokeWidth={width}
        strokeDasharray={dashArray}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={path}
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.75"
        strokeWidth={Math.max(1, width * 0.22)}
        strokeDasharray={dashArray}
        strokeLinecap="round"
      />
      <polygon
        points={head}
        fill={color}
        stroke="#ffffff"
        strokeWidth="1.2"
        strokeLinejoin="round"
        data-testid="order-arrowhead"
      />
      {start && <GlassBead at={start} r={width * 0.5 + 2.4} color={color} />}
    </g>
  );
}

/** A small glass bead: clear, edged in `color`, with a glint. */
export function GlassBead({
  at,
  r,
  color,
}: {
  at: Point;
  r: number;
  color: string;
}) {
  return (
    <g transform={`translate(${at.x.toFixed(1)}, ${at.y.toFixed(1)})`}>
      <circle
        r={r}
        fill="#ffffff"
        fillOpacity="0.6"
        stroke={color}
        strokeWidth="1.4"
      />
      <circle cx={-r * 0.35} cy={-r * 0.35} r={r * 0.32} fill="#ffffff" />
    </g>
  );
}

/**
 * A support (or a leg of a convoy) as a chain of small bubbles from `from` to `to`, edged
 * in `color`.
 */
export function BubbleChain({
  from,
  to,
  color,
  r = 2.8,
  spacing = 10,
  testId = 'support-line',
}: {
  from: Point;
  to: Point;
  color: string;
  r?: number;
  spacing?: number;
  testId?: string;
}) {
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const count = Math.max(2, Math.round(dist / spacing) + 1);
  const beads: Point[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    beads.push({
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
    });
  }
  return (
    <g data-testid={testId} data-arrow-look="glass">
      {beads.map((at) => (
        <GlassBead
          key={`${at.x.toFixed(1)},${at.y.toFixed(1)}`}
          at={at}
          r={r}
          color={color}
        />
      ))}
    </g>
  );
}

/** A themed convoy or support-hold ring's paint, for `PieceRingAt`. */
export function themedRingPaint(
  markers: 'standard' | 'inkBrass' | 'glass',
): { strokeDasharray: string; strokeLinecap: 'round' } | null {
  if (markers === 'inkBrass') {
    return { strokeDasharray: '0.1 4.5', strokeLinecap: 'round' };
  }
  if (markers === 'glass') {
    return { strokeDasharray: '0.1 7', strokeLinecap: 'round' };
  }
  return null;
}

/** A theme's support count on a move: its own hold badge, a little larger. */
export function ThemedBadge({
  markers,
  count,
}: {
  markers: 'inkBrass' | 'glass';
  count: number;
}) {
  const { HoldBadge } = UNIT_MARKERS[markers];
  return (
    <g transform="scale(1.2)">
      <HoldBadge count={count} />
    </g>
  );
}

/** A theme's tag on an order, such as Bounced. */
export function ThemedTag({
  markers,
  text,
}: {
  markers: 'inkBrass' | 'glass';
  text: string;
}) {
  const { Tag } = UNIT_MARKERS[markers];
  return Tag ? <Tag text={text} /> : null;
}
