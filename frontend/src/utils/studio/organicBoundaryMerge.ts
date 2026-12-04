import type { MapViewBox, NodeLayer, Point } from '../../types/mapPack';
import { chaikinChain } from './borderStyles';
import { type FineMesh, finePtKey } from './fineMesh';
import type { BorderGenOptions } from './studioTypes';

interface BoundaryEdge {
  fromKey: string;
  toKey: string;
  from: Point;
  to: Point;
  otherOwner: number;
}

function signedArea(poly: Point[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s * 0.5;
}

function isFrameCorner(p: Point, vb: MapViewBox): boolean {
  const onX =
    Math.abs(p.x - vb.x) < 1.2 || Math.abs(p.x - (vb.x + vb.width)) < 1.2;
  const onY =
    Math.abs(p.y - vb.y) < 1.2 || Math.abs(p.y - (vb.y + vb.height)) < 1.2;
  return onX && onY;
}

function isStraightOnFrame(
  a: Point,
  b: Point,
  mid: Point,
  vb: MapViewBox,
): boolean {
  const minX = vb.x;
  const maxX = vb.x + vb.width;
  const minY = vb.y;
  const maxY = vb.y + vb.height;
  return (
    (Math.abs(a.x - minX) < 1.2 &&
      Math.abs(b.x - minX) < 1.2 &&
      Math.abs(mid.x - minX) < 1.2) ||
    (Math.abs(a.x - maxX) < 1.2 &&
      Math.abs(b.x - maxX) < 1.2 &&
      Math.abs(mid.x - maxX) < 1.2) ||
    (Math.abs(a.y - minY) < 1.2 &&
      Math.abs(b.y - minY) < 1.2 &&
      Math.abs(mid.y - minY) < 1.2) ||
    (Math.abs(a.y - maxY) < 1.2 &&
      Math.abs(b.y - maxY) < 1.2 &&
      Math.abs(mid.y - maxY) < 1.2)
  );
}

function smoothClosedLoop(pts: Point[], passes: number): Point[] {
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    if (cur.length < 3) break;
    const next: Point[] = [];
    for (let i = 0; i < cur.length; i++) {
      const a = cur[i];
      const b = cur[(i + 1) % cur.length];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    cur = next;
  }
  return cur.map((pt) => ({
    x: Number(pt.x.toFixed(1)),
    y: Number(pt.y.toFixed(1)),
  }));
}

function stitchLoops(edges: BoundaryEdge[]): BoundaryEdge[][] {
  const byStart = new Map<string, BoundaryEdge[]>();
  for (const e of edges) {
    const arr = byStart.get(e.fromKey);
    if (arr) arr.push(e);
    else byStart.set(e.fromKey, [e]);
  }
  const used = new Set<BoundaryEdge>();
  const loops: BoundaryEdge[][] = [];

  for (const startEdge of edges) {
    if (used.has(startEdge)) continue;
    const loop: BoundaryEdge[] = [];
    let cur: BoundaryEdge | undefined = startEdge;
    let guard = edges.length + 2;
    while (cur && !used.has(cur) && guard-- > 0) {
      used.add(cur);
      loop.push(cur);
      if (cur.toKey === startEdge.fromKey) break;
      const candidates: BoundaryEdge[] = (byStart.get(cur.toKey) ?? []).filter(
        (cand: BoundaryEdge) => !used.has(cand),
      );
      if (candidates.length === 0) break;
      if (candidates.length === 1) {
        cur = candidates[0];
      } else {
        const sameOwner = candidates.find(
          (cand: BoundaryEdge) => cand.otherOwner === cur?.otherOwner,
        );
        cur = sameOwner ?? candidates[0];
      }
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

function laplacianOpenChain(pts: Point[], passes: number): Point[] {
  let cur = pts.map((p) => ({ x: p.x, y: p.y }));
  for (let p = 0; p < passes; p++) {
    if (cur.length < 3) break;
    const next: Point[] = [cur[0]];
    for (let i = 1; i < cur.length - 1; i++) {
      next.push({
        x: cur[i - 1].x * 0.25 + cur[i].x * 0.5 + cur[i + 1].x * 0.25,
        y: cur[i - 1].y * 0.25 + cur[i].y * 0.5 + cur[i + 1].y * 0.25,
      });
    }
    next.push(cur[cur.length - 1]);
    cur = next;
  }
  return cur.map((pt) => ({
    x: Number(pt.x.toFixed(1)),
    y: Number(pt.y.toFixed(1)),
  }));
}

function smoothChainSegment(
  pts: Point[],
  typeA: string,
  typeB: string | undefined,
  vb: MapViewBox,
  options: BorderGenOptions,
): Point[] {
  if (pts.length <= 2) return pts;
  const mid = pts[Math.floor(pts.length / 2)];
  if (!typeB && isStraightOnFrame(pts[0], pts[pts.length - 1], mid, vb)) {
    return [pts[0], pts[pts.length - 1]];
  }
  if (!typeB) {
    return chaikinChain(pts, 1);
  }
  if (typeA === 'SEA' && typeB === 'SEA') {
    if (options.straightSeaLanes ?? true) {
      return chaikinChain(laplacianOpenChain(pts, 10), 1);
    }
    return chaikinChain(pts, 2);
  }
  if (typeA === 'IMPASSABLE' || typeB === 'IMPASSABLE') {
    return chaikinChain(pts, 2);
  }
  if (typeA === 'SEA' || typeB === 'SEA') {
    return chaikinChain(pts, Math.max(2, (options.curveSmoothing ?? 1) + 1));
  }
  return chaikinChain(pts, Math.max(2, options.curveSmoothing ?? 1));
}

function dedupeFinalPolygon(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const pt of pts) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 0.5) {
      out.push({ x: Number(pt.x.toFixed(1)), y: Number(pt.y.toFixed(1)) });
    }
  }
  if (
    out.length > 2 &&
    Math.hypot(
      out[0].x - out[out.length - 1].x,
      out[0].y - out[out.length - 1].y,
    ) <= 0.5
  ) {
    out.pop();
  }
  return out;
}

function pointInPoly(pt: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    if (
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function smoothBoundaryLoop(
  loop: BoundaryEdge[],
  pIdx: number,
  pid: string,
  pidList: string[],
  nodes: NodeLayer,
  vertexOwners: Map<string, Set<number>>,
  chainCache: Map<string, Point[]>,
  vb: MapViewBox,
  options: BorderGenOptions,
  nodePt?: Point,
): Point[] | null {
  const n = loop.length;
  const cornerIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    const prev = loop[(i - 1 + n) % n];
    const cur = loop[i];
    const owners = vertexOwners.get(cur.fromKey);
    if (
      prev.otherOwner !== cur.otherOwner ||
      (owners && owners.size >= 3) ||
      isFrameCorner(cur.from, vb)
    ) {
      cornerIndices.push(i);
    }
  }

  if (cornerIndices.length === 0) {
    const smoothed = smoothClosedLoop(
      loop.map((e) => e.from),
      Math.max(1, options.curveSmoothing ?? 1),
    );
    const deduped = dedupeFinalPolygon(smoothed);
    return deduped.length >= 3 ? deduped : null;
  }

  const assembled: Point[] = [];
  const cCount = cornerIndices.length;
  for (let c = 0; c < cCount; c++) {
    const start = cornerIndices[c];
    const end = cornerIndices[(c + 1) % cCount];
    const runPts: Point[] = [];
    let idx = start;
    const otherOwner = loop[start].otherOwner;
    for (let step = 0; step <= n; step++) {
      const edge = loop[idx];
      runPts.push(edge.from);
      idx = (idx + 1) % n;
      if (idx === end) {
        runPts.push(edge.to);
        break;
      }
    }

    const ka = finePtKey(runPts[0]);
    const kb = finePtKey(runPts[runPts.length - 1]);
    const midKey = finePtKey(runPts[Math.floor(runPts.length / 2)]);
    const forward = ka < kb;
    const minO = Math.min(pIdx, otherOwner);
    const maxO = Math.max(pIdx, otherOwner);
    const cKey = `${forward ? `${ka}|${kb}` : `${kb}|${ka}`}|${midKey}|${runPts.length}|${minO}|${maxO}`;

    let smoothed = chainCache.get(cKey);
    if (!smoothed) {
      const canonicalPts = forward ? runPts : [...runPts].reverse();
      const typeA = nodes.provinces[pid].type;
      const typeB =
        otherOwner >= 0 ? nodes.provinces[pidList[otherOwner]].type : undefined;
      smoothed = smoothChainSegment(canonicalPts, typeA, typeB, vb, options);
      chainCache.set(cKey, smoothed);
    }
    const oriented = forward ? smoothed : [...smoothed].reverse();
    for (let k = 0; k < oriented.length - 1; k++) {
      assembled.push(oriented[k]);
    }
  }

  const cleaned = dedupeFinalPolygon(assembled);
  if (cleaned.length < 3) return null;
  if (nodePt && !pointInPoly(nodePt, cleaned)) {
    const raw = dedupeFinalPolygon(loop.map((e) => e.from));
    return raw.length >= 3 && pointInPoly(nodePt, raw) ? raw : cleaned;
  }
  return cleaned;
}

/**
 * Merge owned micro-cells per province via opposite half-edge cancellation into all outer
 * island rings and inner holes (`signedArea > 0` primary outer rings, `< 0` holes >= 12 px^2).
 */
export function extractProvinceMultiPolygons(
  mesh: FineMesh,
  owner: Int16Array,
  pidList: string[],
  nodes: NodeLayer,
  options: BorderGenOptions,
  nodePositions?: Record<string, Point>,
): Map<string, Point[][]> {
  const edgePairCells = new Map<string, number[]>();
  for (const cell of mesh.cells) {
    const poly = cell.poly;
    for (let i = 0; i < poly.length; i++) {
      const ka = finePtKey(poly[i]);
      const kb = finePtKey(poly[(i + 1) % poly.length]);
      if (ka === kb) continue;
      const eKey = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const arr = edgePairCells.get(eKey);
      if (arr) arr.push(cell.id);
      else edgePairCells.set(eKey, [cell.id]);
    }
  }

  const boundaryByProv: BoundaryEdge[][] = Array.from(
    { length: pidList.length },
    () => [],
  );
  const vertexOwners = new Map<string, Set<number>>();
  const markVertexOwner = (k: string, o: number) => {
    let set = vertexOwners.get(k);
    if (!set) {
      set = new Set();
      vertexOwners.set(k, set);
    }
    set.add(o);
  };

  for (const cell of mesh.cells) {
    const pIdx = owner[cell.id];
    if (pIdx < 0) continue;
    const poly = cell.poly;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const ka = finePtKey(a);
      const kb = finePtKey(b);
      if (ka === kb) continue;
      const eKey = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const pair = edgePairCells.get(eKey) ?? [];
      let otherOwner = -1;
      for (const cid of pair) {
        if (cid !== cell.id) {
          otherOwner = owner[cid];
          break;
        }
      }
      if (otherOwner === pIdx) continue;
      boundaryByProv[pIdx].push({
        fromKey: ka,
        toKey: kb,
        from: a,
        to: b,
        otherOwner,
      });
      markVertexOwner(ka, pIdx);
      markVertexOwner(ka, otherOwner);
      markVertexOwner(kb, pIdx);
      markVertexOwner(kb, otherOwner);
    }
  }

  const chainCache = new Map<string, Point[]>();
  const result = new Map<string, Point[][]>();
  const vb = mesh.viewBox;

  for (let pIdx = 0; pIdx < pidList.length; pIdx++) {
    const pid = pidList[pIdx];
    const loops = stitchLoops(boundaryByProv[pIdx]);
    if (loops.length === 0) continue;

    const scored = loops
      .map((loop) => ({
        loop,
        area: signedArea(loop.map((e) => e.from)),
      }))
      .sort((a, b) => Math.abs(b.area) - Math.abs(a.area));

    const rings: Point[][] = [];
    for (let idx = 0; idx < scored.length; idx++) {
      const { loop, area } = scored[idx];
      if (idx > 0 && Math.abs(area) < 12) continue;
      const nodePt = area > 0 ? nodePositions?.[pid] : undefined;
      const ring = smoothBoundaryLoop(
        loop,
        pIdx,
        pid,
        pidList,
        nodes,
        vertexOwners,
        chainCache,
        vb,
        options,
        idx === 0 ||
          (nodePt &&
            pointInPoly(
              nodePt,
              loop.map((e) => e.from),
            ))
          ? nodePt
          : undefined,
      );
      if (ring && ring.length >= 3) rings.push(ring);
    }
    if (rings.length > 0) result.set(pid, rings);
  }

  return result;
}

/**
 * Merge owned micro-cells per province via opposite half-edge cancellation, returning the
 * primary outer ring per province for single-polygon consumers.
 */
export function extractProvincePolygons(
  mesh: FineMesh,
  owner: Int16Array,
  pidList: string[],
  nodes: NodeLayer,
  options: BorderGenOptions,
  nodePositions?: Record<string, Point>,
): Map<string, Point[]> {
  const multi = extractProvinceMultiPolygons(
    mesh,
    owner,
    pidList,
    nodes,
    options,
    nodePositions,
  );
  const result = new Map<string, Point[]>();
  for (const [pid, rings] of multi.entries()) {
    if (rings.length > 0) result.set(pid, rings[0]);
  }
  return result;
}
