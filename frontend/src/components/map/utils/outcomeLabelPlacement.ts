import type { Point } from '../../../types/mapPack';
import type { PieceBox } from '../../MapPiece';

/** A label to place: where it wants to sit, which way its order runs, and its size. */
export interface LabelRequest {
  key: string;
  anchor: Point;
  /** The order's direction at the anchor. Labels step across it first, then along it. */
  direction: Point;
  width: number;
  height: number;
}

/** Room kept between a label and a piece or another label. */
const GAP = 3;

/** How far, in label heights across and label widths along, a label may step from its anchor. */
const ACROSS_STEPS = [1, 2, 3];
const ALONG_STEPS = [0.6, 1.2];

/** A box in map coordinates. */
export type MapBox = PieceBox;

/** The box of a `width` × `height` label centered on `p`. */
export function labelBox(p: Point, width: number, height: number): MapBox {
  return {
    x0: p.x - width / 2,
    y0: p.y - height / 2,
    x1: p.x + width / 2,
    y1: p.y + height / 2,
  };
}

function overlapArea(a: MapBox, b: MapBox): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + GAP;
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + GAP;
  return w > 0 && h > 0 ? w * h : 0;
}

function unit(v: Point): Point {
  const len = Math.hypot(v.x, v.y);
  return len > 0 ? { x: v.x / len, y: v.y / len } : { x: 1, y: 0 };
}

/**
 * The spots a label may take, nearest first: its anchor, then stepped across its order to
 * either side, then along it. Upward and leftward steps come first, so ties fall the same
 * way every time.
 */
function candidates(req: LabelRequest): Point[] {
  const along = unit(req.direction);
  const across = { x: -along.y, y: along.x };
  const up = across.y < 0 || (across.y === 0 && across.x < 0) ? 1 : -1;
  const out: Point[] = [req.anchor];
  const at = (dir: Point, n: number) => ({
    x: req.anchor.x + dir.x * n,
    y: req.anchor.y + dir.y * n,
  });
  for (const k of ACROSS_STEPS) {
    const step = k * (req.height + GAP * 2);
    out.push(at(across, step * up), at(across, -step * up));
  }
  for (const k of ALONG_STEPS) {
    const step = k * (req.width + GAP * 2);
    out.push(at(along, -step), at(along, step));
  }
  return out;
}

/**
 * Where each label goes so it covers no piece and no other label: the first free spot in
 * `candidates` order, or the one overlapping least when none is free. Labels are placed in
 * `key` order, so the same turn always lays out the same way.
 */
export function placeOutcomeLabels(
  requests: readonly LabelRequest[],
  obstacles: readonly MapBox[],
): Map<string, Point> {
  const placed = new Map<string, Point>();
  const taken: MapBox[] = [];
  const sorted = [...requests].sort((a, b) =>
    a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
  );
  for (const req of sorted) {
    let best: Point = req.anchor;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const spot of candidates(req)) {
      const box = labelBox(spot, req.width, req.height);
      let score = 0;
      for (const o of obstacles) score += overlapArea(box, o);
      for (const t of taken) score += overlapArea(box, t);
      if (score < bestScore) {
        best = spot;
        bestScore = score;
        if (score === 0) break;
      }
    }
    placed.set(req.key, best);
    taken.push(labelBox(best, req.width, req.height));
  }
  return placed;
}
