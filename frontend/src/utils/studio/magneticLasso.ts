import type { Point } from '../../types/mapPack';
import {
  type BuildMagneticGraphOptions,
  buildMagneticGraph,
  cellKey,
  type MagneticFeatureKind,
  type MagneticGraph,
  pointToCell,
  SPATIAL_CELL,
} from './magneticGraph';
import { MinHeap } from './worldCrop/costGrid';

export {
  type BuildMagneticGraphOptions,
  buildMagneticGraph,
  type MagneticFeatureKind,
  type MagneticGraph,
};

export interface SnapMagneticResult {
  point: Point;
  snapped: boolean;
  kind?: MagneticFeatureKind;
  closingLoop?: boolean;
}

/**
 * Snaps a raw SVG pointer coordinate to the starting anchor (when closing a
 * loop) or to the closest nearby magnetic feature segment within `snapRadius`.
 */
export function snapMagneticPoint(
  graph: MagneticGraph,
  rawPt: Point,
  options: {
    snapRadius?: number;
    closeTarget?: Point | null;
    closeRadius?: number;
    straight?: boolean;
  } = {},
): SnapMagneticResult {
  const closeRadius = options.closeRadius ?? 16;
  if (options.closeTarget) {
    const dClose = Math.hypot(
      rawPt.x - options.closeTarget.x,
      rawPt.y - options.closeTarget.y,
    );
    if (dClose <= closeRadius) {
      return {
        point: options.closeTarget,
        snapped: true,
        closingLoop: true,
      };
    }
  }

  if (options.straight || graph.segments.length === 0) {
    return { point: rawPt, snapped: false };
  }

  const snapRadius = options.snapRadius ?? 16;
  const rCells = Math.ceil(snapRadius / SPATIAL_CELL);
  const [cx, cy] = pointToCell(rawPt);

  let bestScore = snapRadius;
  let bestPt: Point | null = null;
  let bestKind: MagneticFeatureKind | undefined;
  const visited = new Set<number>();

  for (let dx = -rCells; dx <= rCells; dx++) {
    for (let dy = -rCells; dy <= rCells; dy++) {
      const bucket = graph.segmentCells.get(cellKey(cx + dx, cy + dy));
      if (!bucket) continue;
      for (const sIdx of bucket) {
        if (visited.has(sIdx)) continue;
        visited.add(sIdx);
        const seg = graph.segments[sIdx];
        const a = graph.nodes[seg.a];
        const b = graph.nodes[seg.b];
        const vx = b.x - a.x;
        const vy = b.y - a.y;
        const lenSq = vx * vx + vy * vy;
        const t =
          lenSq > 1e-6
            ? Math.max(
                0,
                Math.min(
                  1,
                  ((rawPt.x - a.x) * vx + (rawPt.y - a.y) * vy) / lenSq,
                ),
              )
            : 0;
        const px = a.x + t * vx;
        const py = a.y + t * vy;
        const dist = Math.hypot(rawPt.x - px, rawPt.y - py);
        if (dist > snapRadius) continue;
        const weightedDist = dist * (0.75 + seg.weight);
        if (weightedDist < bestScore) {
          bestScore = weightedDist;
          bestPt = {
            x: Math.round(px * 10) / 10,
            y: Math.round(py * 10) / 10,
          };
          bestKind = seg.kind;
        }
      }
    }
  }

  if (!bestPt) return { point: rawPt, snapped: false };
  return { point: bestPt, snapped: true, kind: bestKind };
}

function collectNearbyNodes(
  graph: MagneticGraph,
  pt: Point,
  radius: number,
): { idx: number; dist: number }[] {
  const rCells = Math.ceil(radius / SPATIAL_CELL);
  const [cx, cy] = pointToCell(pt);
  const out: { idx: number; dist: number }[] = [];
  for (let dx = -rCells; dx <= rCells; dx++) {
    for (let dy = -rCells; dy <= rCells; dy++) {
      const bucket = graph.nodeCells.get(cellKey(cx + dx, cy + dy));
      if (!bucket) continue;
      for (const idx of bucket) {
        const n = graph.nodes[idx];
        const d = Math.hypot(pt.x - n.x, pt.y - n.y);
        if (d <= radius) out.push({ idx, dist: d });
      }
    }
  }
  return out;
}

/**
 * Traces the lowest-cost magnetic segment from `fromPt` to `targetPt`.
 * When `straight` is true or no magnetic feature improves upon open-space
 * travel, returns `[fromPt, targetPt]`.
 */
export function traceMagneticSegment(
  graph: MagneticGraph,
  fromPt: Point,
  targetPt: Point,
  options: { straight?: boolean; snapRadius?: number } = {},
): Point[] {
  const directDist = Math.hypot(targetPt.x - fromPt.x, targetPt.y - fromPt.y);
  if (directDist < 0.5) return [fromPt];
  if (options.straight || graph.nodes.length === 0) {
    return [fromPt, targetPt];
  }

  const snapRadius = options.snapRadius ?? 18;
  const terminalRadius = Math.min(
    110,
    Math.max(snapRadius * 2.2, directDist * 0.35),
  );
  const maxEllipseSum = directDist * 1.85 + snapRadius * 4 + 60;
  const minHeuristicWeight = 0.14;

  const startEntries = collectNearbyNodes(graph, fromPt, terminalRadius);
  const endEntries = collectNearbyNodes(graph, targetPt, terminalRadius);
  if (startEntries.length === 0 || endEntries.length === 0) {
    return [fromPt, targetPt];
  }

  const GOAL_NODE = graph.nodes.length;
  const endJumpCost = new Map<number, number>();
  for (const e of endEntries) {
    endJumpCost.set(e.idx, e.dist);
  }

  const gScore = new Map<number, number>();
  const parent = new Map<number, number>();
  const heap = new MinHeap();

  gScore.set(GOAL_NODE, directDist);
  parent.set(GOAL_NODE, -1);

  for (const s of startEntries) {
    const startCost = s.dist;
    if (startCost >= directDist) continue;
    gScore.set(s.idx, startCost);
    parent.set(s.idx, -1);
    const h =
      Math.hypot(
        graph.nodes[s.idx].x - targetPt.x,
        graph.nodes[s.idx].y - targetPt.y,
      ) * minHeuristicWeight;
    heap.push(s.idx, startCost + h);
  }

  let bestGoalParent = -1;
  let bestGoalCost = directDist;

  while (heap.size > 0) {
    const popped = heap.pop();
    if (!popped) break;
    const [u, fCost] = popped;
    if (fCost >= bestGoalCost) break;
    if (u === GOAL_NODE) break;

    const gU = gScore.get(u);
    if (gU === undefined) continue;

    const jumpToEnd = endJumpCost.get(u);
    if (jumpToEnd !== undefined) {
      const candGoal = gU + jumpToEnd;
      if (candGoal < bestGoalCost - 1e-4) {
        bestGoalCost = candGoal;
        bestGoalParent = u;
        gScore.set(GOAL_NODE, candGoal);
      }
    }

    for (const edge of graph.adj[u]) {
      const v = edge.to;
      const nv = graph.nodes[v];
      const dStart = Math.hypot(nv.x - fromPt.x, nv.y - fromPt.y);
      const dEnd = Math.hypot(nv.x - targetPt.x, nv.y - targetPt.y);
      if (dStart + dEnd > maxEllipseSum) continue;

      const cand = gU + edge.cost;
      if (cand >= bestGoalCost) continue;
      const prevG = gScore.get(v);
      if (prevG === undefined || cand < prevG - 1e-4) {
        gScore.set(v, cand);
        parent.set(v, u);
        heap.push(v, cand + dEnd * minHeuristicWeight);
      }
    }
  }

  if (bestGoalParent === -1) {
    return [fromPt, targetPt];
  }

  const chain: Point[] = [];
  let cur = bestGoalParent;
  let guard = 0;
  while (cur !== -1 && guard++ < 4000) {
    chain.push(graph.nodes[cur]);
    cur = parent.get(cur) ?? -1;
  }
  chain.reverse();

  const out: Point[] = [fromPt];
  for (const pt of chain) {
    const last = out[out.length - 1];
    if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.5) {
      out.push(pt);
    }
  }
  const last = out[out.length - 1];
  if (Math.hypot(targetPt.x - last.x, targetPt.y - last.y) >= 0.5) {
    out.push(targetPt);
  } else {
    out[out.length - 1] = targetPt;
  }
  return out;
}

/** Joins all traced segments of a magnetic loop into a clean polygon vertex ring. */
export function flattenMagneticSegments(segments: Point[][]): Point[] {
  const out: Point[] = [];
  for (const seg of segments) {
    for (const pt of seg) {
      const last = out[out.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.5) {
        out.push(pt);
      }
    }
  }
  if (
    out.length >= 2 &&
    Math.hypot(
      out[0].x - out[out.length - 1].x,
      out[0].y - out[out.length - 1].y,
    ) < 0.75
  ) {
    out.pop();
  }
  return out;
}
