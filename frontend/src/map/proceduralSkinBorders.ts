import type {
  GeometryLayer,
  MapViewBox,
  NodeLayer,
  Point,
} from '../types/mapPack';
import type { AutoSkinId } from './autoMapSkins';
import {
  displace,
  type PolygonShape,
  parsePathRings,
  parsePolygonPoints,
  pointInShape,
  ringsBBox,
  type Segment,
  subdivideSegment,
} from './proceduralPathGeom';

export { displace, parsePathRings, parsePolygonPoints };

const FRAME_MARGIN = 1.5;
const PROBE_OFFSET = 1.5;
const SEA_SUBDIV_STEP = 10;

function fmt(v: number): string {
  return v.toFixed(1).replace(/\.0$/, '');
}

function quantKey(p: Point): string {
  return `${Math.round(p.x * 2)},${Math.round(p.y * 2)}`;
}

function edgeKey(a: Point, b: Point): string {
  const ka = quantKey(a);
  const kb = quantKey(b);
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

function onFrameEdge(a: Point, b: Point, vb: MapViewBox): boolean {
  const minX = vb.x + FRAME_MARGIN;
  const maxX = vb.x + vb.width - FRAME_MARGIN;
  const minY = vb.y + FRAME_MARGIN;
  const maxY = vb.y + vb.height - FRAME_MARGIN;
  return (
    (a.x <= minX && b.x <= minX) ||
    (a.x >= maxX && b.x >= maxX) ||
    (a.y <= minY && b.y <= minY) ||
    (a.y >= maxY && b.y >= maxY)
  );
}

function ringSegments(ring: Point[]): Segment[] {
  const segs: Segment[] = [];
  for (let i = 0; i + 1 < ring.length; i++) {
    if (quantKey(ring[i]) !== quantKey(ring[i + 1])) {
      segs.push([ring[i], ring[i + 1]]);
    }
  }
  return segs;
}

function chainSegments(segments: Segment[]): Point[][] {
  if (segments.length === 0) return [];
  const adj = new Map<string, number[]>();
  const add = (k: string, idx: number) => {
    const list = adj.get(k);
    if (list) list.push(idx);
    else adj.set(k, [idx]);
  };
  for (let i = 0; i < segments.length; i++) {
    add(quantKey(segments[i][0]), i);
    add(quantKey(segments[i][1]), i);
  }

  const used = new Uint8Array(segments.length);
  const chains: Point[][] = [];
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const chain: Point[] = [segments[i][0], segments[i][1]];
    for (const atEnd of [true, false]) {
      while (true) {
        const tip = atEnd ? chain[chain.length - 1] : chain[0];
        const tk = quantKey(tip);
        const nextIdx = (adj.get(tk) ?? []).find((c) => !used[c]) ?? -1;
        if (nextIdx < 0) break;
        used[nextIdx] = 1;
        const [sa, sb] = segments[nextIdx];
        const other = quantKey(sa) === tk ? sb : sa;
        if (atEnd) chain.push(other);
        else chain.unshift(other);
      }
    }
    chains.push(chain);
  }
  return chains;
}

function chainsToPathD(chains: Point[][], wobble: boolean): string {
  const parts: string[] = [];
  for (const chain of chains) {
    if (chain.length < 2) continue;
    const pts = wobble ? chain.map((p) => displace(p.x, p.y)) : chain;
    let d = `M${fmt(pts[0].x)},${fmt(pts[0].y)}`;
    for (let i = 1; i < pts.length; i++)
      d += `L${fmt(pts[i].x)},${fmt(pts[i].y)}`;
    parts.push(d);
  }
  return parts.join('');
}

function findOtherLandOwner(
  pt: Point,
  excludeId: string,
  landShapes: PolygonShape[],
): string | null {
  for (const shape of landShapes) {
    if (shape.id !== excludeId && pointInShape(pt, shape)) return shape.id;
  }
  return null;
}

function classifyEdges(
  nodes: NodeLayer,
  geometry: GeometryLayer,
  vb: MapViewBox,
) {
  const landShapes: PolygonShape[] = [];
  const impassableShapes: PolygonShape[] = [];
  const seaEdgeOwners = new Map<string, { owners: string[]; seg: Segment }>();

  for (const [id, geom] of Object.entries(geometry.provinces)) {
    const prov = nodes.provinces[id];
    if (!prov || !geom.path) continue;
    const rings = parsePathRings(geom.path);
    if (rings.length === 0) continue;
    if (prov.type === 'SEA') {
      for (const ring of rings) {
        for (const seg of ringSegments(ring)) {
          const key = edgeKey(seg[0], seg[1]);
          const existing = seaEdgeOwners.get(key);
          if (existing) {
            if (!existing.owners.includes(id)) existing.owners.push(id);
          } else {
            seaEdgeOwners.set(key, { owners: [id], seg });
          }
        }
      }
    } else {
      landShapes.push({ id, rings, bbox: ringsBBox(rings) });
    }
  }

  for (const shape of geometry.impassableShapes) {
    if (shape.transform) continue;
    const rings =
      shape.kind === 'polygon'
        ? [parsePolygonPoints(shape.geometry)]
        : parsePathRings(shape.geometry);
    if (rings.length > 0) {
      impassableShapes.push({ id: shape.id, rings, bbox: ringsBBox(rings) });
    }
  }

  const allLand = [...landShapes, ...impassableShapes];
  const landBorders = new Map<string, Segment[]>();
  const coastlines: Segment[] = [];

  for (const shape of landShapes) {
    for (const ring of shape.rings) {
      for (const seg of ringSegments(ring)) {
        const [a, b] = seg;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len < 1e-4) continue;
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        const nx = (-dy / len) * PROBE_OFFSET;
        const ny = (dx / len) * PROBE_OFFSET;
        const neighbor =
          findOtherLandOwner(
            { x: mx + nx, y: my + ny },
            shape.id,
            landShapes,
          ) ??
          findOtherLandOwner({ x: mx - nx, y: my - ny }, shape.id, landShapes);

        if (neighbor) {
          if (shape.id < neighbor) {
            const pair = `${shape.id} ${neighbor}`;
            const list = landBorders.get(pair);
            if (list) list.push(seg);
            else landBorders.set(pair, [seg]);
          }
        } else if (!onFrameEdge(a, b, vb)) {
          coastlines.push(seg);
        }
      }
    }
  }

  for (const shape of impassableShapes) {
    for (const ring of shape.rings) {
      for (const seg of ringSegments(ring)) {
        if (!onFrameEdge(seg[0], seg[1], vb)) coastlines.push(seg);
      }
    }
  }

  const seaBorders: Segment[] = [];
  for (const { owners, seg } of seaEdgeOwners.values()) {
    if (owners.length < 2) continue;
    for (const sub of subdivideSegment(seg[0], seg[1], SEA_SUBDIV_STEP)) {
      const mid = {
        x: (sub[0].x + sub[1].x) * 0.5,
        y: (sub[0].y + sub[1].y) * 0.5,
      };
      if (!allLand.some((s) => pointInShape(mid, s))) seaBorders.push(sub);
    }
  }

  return { landBorders, seaBorders, coastlines };
}

/** Generates the `borders` SVG (`<path data-between="AAA BBB" .../>`) for `LandBordersLayer`. */
export function buildProceduralBordersSvg(
  nodes: NodeLayer,
  geometry: GeometryLayer,
  vb: MapViewBox,
): string {
  const { landBorders } = classifyEdges(nodes, geometry, vb);
  const paths: string[] = [];
  for (const [pair, segs] of landBorders.entries()) {
    const d = chainsToPathD(chainSegments(segs), false);
    if (d) paths.push(`<path data-between="${pair}" d="${d}"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.x} ${vb.y} ${vb.width} ${vb.height}" fill="none">${paths.join('')}</svg>`;
}

/** Generates the filter-free live `foreground` SVG for a procedural look. */
export function buildProceduralForegroundSvg(
  skinId: Exclude<AutoSkinId, 'classic'>,
  nodes: NodeLayer,
  geometry: GeometryLayer,
  vb: MapViewBox,
): string {
  const { landBorders, seaBorders, coastlines } = classifyEdges(
    nodes,
    geometry,
    vb,
  );
  const wobble = skinId === 'lamplit' || skinId === 'pearl';
  const coastD = chainsToPathD(chainSegments(coastlines), wobble);
  const seaD = chainsToPathD(chainSegments(seaBorders), wobble);
  const parts: string[] = [];

  if (skinId === 'table' || skinId === 'table-light') {
    const coastInk = skinId === 'table' ? '#a8946d' : '#5f4b38';
    const coastW = skinId === 'table' ? '0.9' : '1.05';
    const seaInk = skinId === 'table' ? '#7fa9b4' : '#eef4f1';
    const seaW = skinId === 'table' ? '0.8' : '0.85';
    const seaOp = skinId === 'table' ? '0.72' : '0.8';
    if (seaD) {
      parts.push(
        `<path d="${seaD}" stroke="${seaInk}" stroke-width="${seaW}" stroke-dasharray="5 4" opacity="${seaOp}" stroke-linejoin="round" stroke-linecap="round"/>`,
      );
    }
    if (coastD) {
      parts.push(
        `<path d="${coastD}" stroke="${coastInk}" stroke-width="${coastW}" stroke-linejoin="round" stroke-linecap="round"/>`,
      );
    }
  } else {
    const allLandSegs: Segment[] = [];
    for (const segs of landBorders.values()) allLandSegs.push(...segs);
    const landD = chainsToPathD(chainSegments(allLandSegs), wobble);
    const ink = skinId === 'lamplit' ? '#c9a04a' : '#4c6b94';
    const coastW = skinId === 'lamplit' ? '1.3' : '1.2';
    const borderW = skinId === 'lamplit' ? '0.8' : '0.75';
    const borderOp = skinId === 'lamplit' ? '0.85' : '0.78';
    if (seaD) {
      parts.push(
        `<path d="${seaD}" stroke="${ink}" stroke-width="${borderW}" stroke-dasharray="5 4" opacity="${borderOp}" stroke-linejoin="round" stroke-linecap="round"/>`,
      );
    }
    if (landD) {
      parts.push(
        `<path d="${landD}" stroke="${ink}" stroke-width="${borderW}" opacity="${borderOp}" stroke-linejoin="round" stroke-linecap="round"/>`,
      );
    }
    if (coastD) {
      parts.push(
        `<path d="${coastD}" stroke="${ink}" stroke-width="${coastW}" stroke-linejoin="round" stroke-linecap="round"/>`,
      );
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.x} ${vb.y} ${vb.width} ${vb.height}" fill="none">${parts.join('')}</svg>`;
}
