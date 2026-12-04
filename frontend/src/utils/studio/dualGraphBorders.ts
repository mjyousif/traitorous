import type { MapViewBox, NodeLayer, Point } from '../../types/mapPack';
import { edgesFromNodeLayer, segmentsCross } from './planarGraph';
import type { StudioEdge } from './studioTypes';

interface GraphEdge {
  u: string;
  v: string;
}

function triangleCircumcenter(a: Point, b: Point, c: Point): Point | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) <= 1e-6) return null;
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  return {
    x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d,
    y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d,
  };
}

function pointStrictlyInTriangle(
  p: Point,
  a: Point,
  b: Point,
  c: Point,
): boolean {
  const area2 = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (Math.abs(area2) <= 1e-6) return false;
  const s = area2 > 0 ? 1 : -1;
  const c1 = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) * s;
  const c2 = ((c.x - b.x) * (p.y - b.y) - (c.y - b.y) * (p.x - b.x)) * s;
  const c3 = ((a.x - c.x) * (p.y - c.y) - (a.y - c.y) * (p.x - c.x)) * s;
  const eps = Math.abs(area2) * 0.02;
  return c1 > eps && c2 > eps && c3 > eps;
}

function pointToSegmentDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq),
  );
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function signedArea(poly: Point[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

function clipPolygonToViewBox(poly: Point[], vb: MapViewBox): Point[] {
  const minX = vb.x;
  const maxX = vb.x + vb.width;
  const minY = vb.y;
  const maxY = vb.y + vb.height;
  const clipEdge = (
    pts: Point[],
    inside: (p: Point) => boolean,
    intersect: (a: Point, b: Point) => Point,
  ): Point[] => {
    const out: Point[] = [];
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const prev = pts[(i + pts.length - 1) % pts.length];
      const curIn = inside(cur);
      const prevIn = inside(prev);
      if (curIn) {
        if (!prevIn) out.push(intersect(prev, cur));
        out.push(cur);
      } else if (prevIn) {
        out.push(intersect(prev, cur));
      }
    }
    return out;
  };
  let cur = poly;
  cur = clipEdge(
    cur,
    (p) => p.x >= minX,
    (a, b) => ({
      x: minX,
      y: a.y + ((minX - a.x) / (b.x - a.x || 1e-9)) * (b.y - a.y),
    }),
  );
  cur = clipEdge(
    cur,
    (p) => p.x <= maxX,
    (a, b) => ({
      x: maxX,
      y: a.y + ((maxX - a.x) / (b.x - a.x || 1e-9)) * (b.y - a.y),
    }),
  );
  cur = clipEdge(
    cur,
    (p) => p.y >= minY,
    (a, b) => ({
      x: a.x + ((minY - a.y) / (b.y - a.y || 1e-9)) * (b.x - a.x),
      y: minY,
    }),
  );
  cur = clipEdge(
    cur,
    (p) => p.y <= maxY,
    (a, b) => ({
      x: a.x + ((maxY - a.y) / (b.y - a.y || 1e-9)) * (b.x - a.x),
      y: maxY,
    }),
  );
  return cur;
}

function dedupePoly(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const pt of pts) {
    const prev = out[out.length - 1];
    const rx = Number(pt.x.toFixed(1));
    const ry = Number(pt.y.toFixed(1));
    if (!prev || Math.hypot(rx - prev.x, ry - prev.y) > 0.4) {
      out.push({ x: rx, y: ry });
    }
  }
  if (
    out.length > 2 &&
    Math.hypot(
      out[0].x - out[out.length - 1].x,
      out[0].y - out[out.length - 1].y,
    ) <= 0.4
  ) {
    out.pop();
  }
  return out;
}

function computeFaceDualPoint(
  faceVerts: string[],
  pos: Record<string, Point>,
  polylabel: (poly: Point[]) => Point,
): Point {
  const realCount = faceVerts.filter((id) => !id.startsWith('__F_')).length;
  const pts = faceVerts.map((id) => pos[id]);

  // Mixed real + outer-frame face: project heavily toward frame vertices so outer polygons clip flush to the viewBox
  if (realCount > 0 && realCount < faceVerts.length) {
    let sx = 0;
    let sy = 0;
    let wSum = 0;
    for (const id of faceVerts) {
      const w = id.startsWith('__F_') ? 2.0 : 1.0;
      sx += pos[id].x * w;
      sy += pos[id].y * w;
      wSum += w;
    }
    return {
      x: Number((sx / wSum).toFixed(1)),
      y: Number((sy / wSum).toFixed(1)),
    };
  }

  if (pts.length === 3) {
    const [a, b, c] = pts;
    const centroid = {
      x: (a.x + b.x + c.x) / 3,
      y: (a.y + b.y + c.y) / 3,
    };
    const circum = triangleCircumcenter(a, b, c);
    if (circum && pointStrictlyInTriangle(circum, a, b, c)) {
      return {
        x: Number((circum.x * 0.6 + centroid.x * 0.4).toFixed(1)),
        y: Number((circum.y * 0.6 + centroid.y * 0.4).toFixed(1)),
      };
    }
    const la = Math.hypot(b.x - c.x, b.y - c.y);
    const lb = Math.hypot(a.x - c.x, a.y - c.y);
    const lc = Math.hypot(a.x - b.x, a.y - b.y);
    const peri = la + lb + lc;
    if (peri <= 1e-6) return centroid;
    const incenter = {
      x: (la * a.x + lb * b.x + lc * c.x) / peri,
      y: (la * a.y + lb * b.y + lc * c.y) / peri,
    };
    return {
      x: Number((centroid.x * 0.45 + incenter.x * 0.55).toFixed(1)),
      y: Number((centroid.y * 0.45 + incenter.y * 0.55).toFixed(1)),
    };
  }

  const center = polylabel(pts);
  return { x: Number(center.x.toFixed(1)), y: Number(center.y.toFixed(1)) };
}

/**
 * Construct canonical dual-graph polygons directly from planar map topology so every
 * canonical edge yields a real shared border segment and non-adjacent provinces avoid
 * accidental borders. Returns `null` if the graph is crossing or cannot yield >=3-vertex cells.
 */
export function buildDualGraphCells(
  nodes: NodeLayer,
  nodePositions: Record<string, Point>,
  viewBox: MapViewBox,
  polylabel: (poly: Point[]) => Point,
  studioEdges?: StudioEdge[],
): Map<string, Point[]> | null {
  const realIds = Object.keys(nodes.provinces).filter((id) =>
    Boolean(nodePositions[id]),
  );
  if (realIds.length < 2) return null;

  const pos: Record<string, Point> = {};
  for (const id of realIds) pos[id] = nodePositions[id];

  const m = Math.max(viewBox.width, viewBox.height) * 0.65;
  const x0 = viewBox.x - m;
  const x1 = viewBox.x + viewBox.width + m;
  const y0 = viewBox.y - m;
  const y1 = viewBox.y + viewBox.height + m;
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const frameIds = [
    '__F_0',
    '__F_1',
    '__F_2',
    '__F_3',
    '__F_4',
    '__F_5',
    '__F_6',
    '__F_7',
  ];
  const frameCoords: Point[] = [
    { x: x0, y: y0 },
    { x: mx, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: my },
    { x: x1, y: y1 },
    { x: mx, y: y1 },
    { x: x0, y: y1 },
    { x: x0, y: my },
  ];
  frameIds.forEach((fid, idx) => {
    pos[fid] = frameCoords[idx];
  });

  const allIds = [...realIds, ...frameIds];
  const edges: GraphEdge[] = [];
  const edgeSet = new Set<string>();
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  const canAddEdge = (a: string, b: string): boolean => {
    if (a === b) return false;
    const k = pairKey(a, b);
    if (edgeSet.has(k)) return false;
    const pa = pos[a];
    const pb = pos[b];
    for (const w of allIds) {
      if (w === a || w === b) continue;
      if (pointToSegmentDist(pos[w], pa, pb) < 2) return false;
    }
    for (const e of edges) {
      if (e.u === a || e.u === b || e.v === a || e.v === b) continue;
      if (segmentsCross(pa, pb, pos[e.u], pos[e.v])) return false;
    }
    return true;
  };

  const addEdge = (a: string, b: string) => {
    edgeSet.add(pairKey(a, b));
    edges.push({ u: a, v: b });
  };

  // 1. Canonical navigable & explicit border edges
  const baseEdges = studioEdges ?? edgesFromNodeLayer(nodes);
  for (const ce of baseEdges) {
    if (!pos[ce.from] || !pos[ce.to]) continue;
    const pa = pos[ce.from];
    const pb = pos[ce.to];
    for (const existing of edges) {
      if (
        existing.u === ce.from ||
        existing.u === ce.to ||
        existing.v === ce.from ||
        existing.v === ce.to
      ) {
        continue;
      }
      if (segmentsCross(pa, pb, pos[existing.u], pos[existing.v])) {
        return null;
      }
    }
    addEdge(ce.from, ce.to);
  }

  // 2. Outer frame ring
  for (let i = 0; i < frameIds.length; i++) {
    addEdge(frameIds[i], frameIds[(i + 1) % frameIds.length]);
  }

  // 3. Geometric-only anchor edges for under-connected IMPASSABLE provinces
  const impIds = realIds.filter(
    (id) => nodes.provinces[id].type === 'IMPASSABLE',
  );
  for (const imp of impIds) {
    let degree = edges.filter((e) => e.u === imp || e.v === imp).length;
    if (degree >= 3) continue;
    const sortedTargets = allIds
      .filter((t) => t !== imp)
      .sort(
        (a, b) =>
          Math.hypot(pos[a].x - pos[imp].x, pos[a].y - pos[imp].y) -
          Math.hypot(pos[b].x - pos[imp].x, pos[b].y - pos[imp].y),
      );
    for (const target of sortedTargets) {
      if (canAddEdge(imp, target)) {
        addEdge(imp, target);
        degree += 1;
        if (degree >= 3) break;
      }
    }
  }

  // 4. Triangulate outer ring cleanly from real provinces to frame vertices
  const candidates: { u: string; f: string; d: number }[] = [];
  for (const u of realIds) {
    for (const f of frameIds) {
      candidates.push({
        u,
        f,
        d: Math.hypot(pos[u].x - pos[f].x, pos[u].y - pos[f].y),
      });
    }
  }
  candidates.sort((a, b) => a.d - b.d);
  for (const c of candidates) {
    if (canAddEdge(c.u, c.f)) addEdge(c.u, c.f);
  }

  // 5. DCEL half-edge cyclic neighbor lists (increasing atan2 = clockwise in SVG y-down)
  const nbrs = new Map<string, string[]>();
  for (const id of allIds) nbrs.set(id, []);
  for (const e of edges) {
    nbrs.get(e.u)?.push(e.v);
    nbrs.get(e.v)?.push(e.u);
  }
  for (const [id, list] of nbrs.entries()) {
    const p0 = pos[id];
    list.sort(
      (a, b) =>
        Math.atan2(pos[a].y - p0.y, pos[a].x - p0.x) -
        Math.atan2(pos[b].y - p0.y, pos[b].x - p0.x),
    );
  }

  // Extract directed faces: next half-edge from u->v is predecessor of v->u in v's list
  const halfEdgeFace = new Map<string, number>();
  const facePoints: Point[] = [];
  for (const u of allIds) {
    for (const v of nbrs.get(u) ?? []) {
      const startKey = `${u}->${v}`;
      if (halfEdgeFace.has(startKey)) continue;
      const cycle: string[] = [];
      let curU = u;
      let curV = v;
      for (let step = 0; step < 600; step++) {
        const he = `${curU}->${curV}`;
        if (halfEdgeFace.has(he)) break;
        halfEdgeFace.set(he, facePoints.length);
        cycle.push(curU);
        const vList = nbrs.get(curV) ?? [];
        const backIdx = vList.indexOf(curU);
        if (backIdx === -1 || vList.length === 0) break;
        const nextV = vList[(backIdx - 1 + vList.length) % vList.length];
        curU = curV;
        curV = nextV;
        if (curU === u && curV === v) break;
      }
      if (cycle.length >= 3) {
        const pts = cycle.map((id) => pos[id]);
        const isOuter =
          cycle.every((id) => id.startsWith('__F_')) && signedArea(pts) < 0;
        facePoints.push(
          isOuter
            ? { x: Number.NaN, y: Number.NaN }
            : computeFaceDualPoint(cycle, pos, polylabel),
        );
      } else {
        facePoints.push({ x: Number.NaN, y: Number.NaN });
      }
    }
  }

  // 6. Build each real province's polygon from incident faces in cyclic order
  const cells = new Map<string, Point[]>();
  for (const pid of realIds) {
    const ring = nbrs.get(pid) ?? [];
    if (ring.length < 3) return null;
    const rawVerts: Point[] = [];
    for (const nxt of ring) {
      const fId = halfEdgeFace.get(`${pid}->${nxt}`);
      if (fId === undefined) return null;
      const fp = facePoints[fId];
      if (!Number.isFinite(fp.x) || !Number.isFinite(fp.y)) return null;
      rawVerts.push(fp);
    }
    const clipped = dedupePoly(clipPolygonToViewBox(rawVerts, viewBox));
    if (clipped.length < 3 || Math.abs(signedArea(clipped)) < 25) {
      return null;
    }
    cells.set(pid, clipped);
  }
  return cells;
}
