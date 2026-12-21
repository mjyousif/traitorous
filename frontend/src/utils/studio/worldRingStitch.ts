import type { MapViewBox, Point } from '../../types/mapPack';
import { chaikinChain } from './borderStyles';

function ptKey(p: Point): string {
  return `${Math.round(p.x * 4)},${Math.round(p.y * 4)}`;
}

export function signedArea(poly: Point[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s * 0.5;
}

interface BoundaryEdge {
  fromKey: string;
  toKey: string;
  from: Point;
  to: Point;
  other: number;
}

/**
 * Merge owned Voronoi cells per province via opposite half-edge cancellation into
 * watertight multi-polygons (outer rings + island holes), smoothing shared non-junction
 * chains with pinned corners.
 */
export function stitchAndSmoothWorldRings(
  cellCount: number,
  polys: Point[][],
  owner: Int16Array,
  provIsSea: boolean[],
  vb: MapViewBox,
): Map<number, Point[][]> {
  const edgeCells = new Map<string, number[]>();
  for (let cid = 0; cid < cellCount; cid++) {
    const poly = polys[cid];
    for (let i = 0; i < poly.length; i++) {
      const ka = ptKey(poly[i]);
      const kb = ptKey(poly[(i + 1) % poly.length]);
      if (ka === kb) continue;
      const eKey = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const arr = edgeCells.get(eKey);
      if (arr) arr.push(cid);
      else edgeCells.set(eKey, [cid]);
    }
  }

  const provEdges = new Map<number, BoundaryEdge[]>();
  const vertOwners = new Map<string, Set<number>>();
  const mark = (k: string, o: number) => {
    let s = vertOwners.get(k);
    if (!s) {
      s = new Set();
      vertOwners.set(k, s);
    }
    s.add(o);
  };

  for (let cid = 0; cid < cellCount; cid++) {
    const o = owner[cid];
    if (o < 0) continue;
    const poly = polys[cid];
    let list = provEdges.get(o);
    if (!list) {
      list = [];
      provEdges.set(o, list);
    }
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const ka = ptKey(a);
      const kb = ptKey(b);
      if (ka === kb) continue;
      const eKey = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const pair = edgeCells.get(eKey) ?? [];
      let other = -1;
      for (const nId of pair) {
        if (nId !== cid) {
          other = owner[nId];
          break;
        }
      }
      if (other === o) continue;
      list.push({ fromKey: ka, toKey: kb, from: a, to: b, other });
      mark(ka, o);
      mark(ka, other);
      mark(kb, o);
      mark(kb, other);
    }
  }

  const isFrameCorner = (p: Point) =>
    (Math.abs(p.x - vb.x) < 1 || Math.abs(p.x - (vb.x + vb.width)) < 1) &&
    (Math.abs(p.y - vb.y) < 1 || Math.abs(p.y - (vb.y + vb.height)) < 1);
  const isOnFrameLine = (a: Point, b: Point) =>
    (Math.abs(a.x - vb.x) < 1 && Math.abs(b.x - vb.x) < 1) ||
    (Math.abs(a.x - (vb.x + vb.width)) < 1 &&
      Math.abs(b.x - (vb.x + vb.width)) < 1) ||
    (Math.abs(a.y - vb.y) < 1 && Math.abs(b.y - vb.y) < 1) ||
    (Math.abs(a.y - (vb.y + vb.height)) < 1 &&
      Math.abs(b.y - (vb.y + vb.height)) < 1);

  const chainCache = new Map<string, Point[]>();
  const result = new Map<number, Point[][]>();

  for (const [pIdx, edges] of provEdges.entries()) {
    const byStart = new Map<string, BoundaryEdge[]>();
    for (const e of edges) {
      const arr = byStart.get(e.fromKey);
      if (arr) arr.push(e);
      else byStart.set(e.fromKey, [e]);
    }
    const used = new Set<BoundaryEdge>();
    const rings: Point[][] = [];

    for (const start of edges) {
      if (used.has(start)) continue;
      const loop: BoundaryEdge[] = [];
      let cur: BoundaryEdge | undefined = start;
      let guard = edges.length + 2;
      while (cur && !used.has(cur) && guard-- > 0) {
        used.add(cur);
        loop.push(cur);
        if (cur.toKey === start.fromKey) break;
        const cands: BoundaryEdge[] = (byStart.get(cur.toKey) ?? []).filter(
          (c: BoundaryEdge) => !used.has(c),
        );
        if (!cands.length) break;
        cur =
          cands.find((c: BoundaryEdge) => c.other === cur?.other) ?? cands[0];
      }
      if (loop.length < 3) continue;

      const corners: number[] = [];
      for (let i = 0; i < loop.length; i++) {
        const prev = loop[(i - 1 + loop.length) % loop.length];
        const curr = loop[i];
        if (
          prev.other !== curr.other ||
          (vertOwners.get(curr.fromKey)?.size ?? 0) >= 3 ||
          isFrameCorner(curr.from)
        ) {
          corners.push(i);
        }
      }

      if (corners.length === 0) {
        const raw = loop.map((e) => e.from);
        if (Math.abs(signedArea(raw)) >= 12) rings.push(raw);
        continue;
      }

      const assembled: Point[] = [];
      for (let c = 0; c < corners.length; c++) {
        const sIdx = corners[c];
        const eIdx = corners[(c + 1) % corners.length];
        const other = loop[sIdx].other;
        const run: Point[] = [];
        let idx = sIdx;
        for (let step = 0; step <= loop.length; step++) {
          const edge = loop[idx];
          run.push(edge.from);
          idx = (idx + 1) % loop.length;
          if (idx === eIdx) {
            run.push(edge.to);
            break;
          }
        }
        const ka = ptKey(run[0]);
        const kb = ptKey(run[run.length - 1]);
        const fwd = ka < kb;
        const midKey = ptKey(run[Math.floor(run.length / 2)]);
        const cKey = `${fwd ? `${ka}|${kb}` : `${kb}|${ka}`}|${midKey}|${Math.min(pIdx, other)}|${Math.max(pIdx, other)}`;
        let smooth = chainCache.get(cKey);
        if (!smooth) {
          const canon = fwd ? run : [...run].reverse();
          const onFrame =
            other < 0 && isOnFrameLine(canon[0], canon[canon.length - 1]);
          if (onFrame || canon.length <= 2) {
            smooth = [canon[0], canon[canon.length - 1]];
          } else {
            const bothSea = other >= 0 && provIsSea[pIdx] && provIsSea[other];
            smooth = chaikinChain(canon, bothSea ? 1 : 2);
          }
          chainCache.set(cKey, smooth);
        }
        const ori = fwd ? smooth : [...smooth].reverse();
        for (let k = 0; k < ori.length - 1; k++) assembled.push(ori[k]);
      }
      if (assembled.length >= 3 && Math.abs(signedArea(assembled)) >= 12) {
        rings.push(assembled);
      }
    }

    rings.sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)));
    if (rings.length > 0) result.set(pIdx, rings);
  }

  return result;
}
