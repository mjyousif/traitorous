import type {
  GeometryLayer,
  ImpassableShape,
  MapViewBox,
  NodeLayer,
  Point,
  ProvinceBorderGeometry,
  ProvinceStyle,
} from '../../types/mapPack';
import {
  applyFantasyAtlasBorders,
  applyFractalSharedBorders,
} from './borderStyles';
import { buildDualGraphCells } from './dualGraphBorders';
import type { BorderGenOptions, StudioEdge } from './studioTypes';

const EPS = 1e-6;

/** Clip convex polygon `poly` against half-plane where dot(p - mid, normal) <= 0. */
function clipPolygonByHalfPlane(
  poly: Point[],
  siteA: Point,
  siteB: Point,
): Point[] {
  if (poly.length < 3) return [];
  const mx = (siteA.x + siteB.x) / 2;
  const my = (siteA.y + siteB.y) / 2;
  const nx = siteB.x - siteA.x;
  const ny = siteB.y - siteA.y;

  const isInside = (p: Point) => (p.x - mx) * nx + (p.y - my) * ny <= EPS;
  const intersect = (p1: Point, p2: Point): Point => {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const denom = dx * nx + dy * ny;
    if (Math.abs(denom) <= 1e-9) return { x: p1.x, y: p1.y };
    const t = ((mx - p1.x) * nx + (my - p1.y) * ny) / denom;
    return {
      x: p1.x + t * dx,
      y: p1.y + t * dy,
    };
  };

  const out: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const curIn = isInside(cur);
    const prevIn = isInside(prev);
    if (curIn) {
      if (!prevIn) out.push(intersect(prev, cur));
      out.push(cur);
    } else if (prevIn) {
      out.push(intersect(prev, cur));
    }
  }
  return out;
}

function dedupeClosePoints(poly: Point[]): Point[] {
  const out: Point[] = [];
  for (const pt of poly) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 0.4) {
      out.push({ x: Number(pt.x.toFixed(1)), y: Number(pt.y.toFixed(1)) });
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

export function serializePolygonPath(pts: Point[]): string {
  if (pts.length === 0) return '';
  return `${pts
    .map(
      (p, idx) =>
        `${idx === 0 ? 'M' : 'L'}${Number(p.x.toFixed(1))},${Number(p.y.toFixed(1))}`,
    )
    .join(' ')} Z`;
}

/** Serialize multiple closed rings (outer islands and/or inner holes) into one SVG path. */
export function serializeMultiPolygonPath(rings: Point[][]): string {
  return rings
    .filter((ring) => ring.length >= 3)
    .map(serializePolygonPath)
    .filter(Boolean)
    .join(' ');
}

/** Parse one or more `M/L ... Z` subpaths into polygon vertex arrays. */
export function parseMultiPolygonPath(pathD: string): Point[][] {
  if (!pathD) return [];
  const subpaths = pathD
    .split(/(?=[Mm])/)
    .map((s) => s.trim())
    .filter(Boolean);
  const rings: Point[][] = [];
  for (const sub of subpaths) {
    const nums = sub.match(/-?\d+(?:\.\d+)?/g);
    if (!nums || nums.length < 6) continue;
    const pts: Point[] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      pts.push({ x: Number(nums[i]), y: Number(nums[i + 1]) });
    }
    if (pts.length >= 3) rings.push(pts);
  }
  return rings;
}

/** Parse simple `M/L` SVG path polygons into vertex arrays. */
export function parsePolygonPath(pathD: string): Point[] {
  const nums = pathD.match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 6) return [];
  const pts: Point[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push({ x: Number(nums[i]), y: Number(nums[i + 1]) });
  }
  return pts;
}

function pointInPolygon(pt: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToPolygon(pt: Point, poly: Point[]): number {
  let minSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq > 0 ? ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq : 0;
    t = Math.max(0, Math.min(1, t));
    const px = a.x + t * dx;
    const py = a.y + t * dy;
    minSq = Math.min(minSq, (pt.x - px) ** 2 + (pt.y - py) ** 2);
  }
  const d = Math.sqrt(minSq);
  return pointInPolygon(pt, poly) ? d : -d;
}

/** Compute Pole of Inaccessibility (visual center inside polygon) for anchors. */
export function computePolylabel(poly: Point[]): Point {
  if (poly.length === 0) return { x: 0, y: 0 };
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let sumX = 0;
  let sumY = 0;
  for (const p of poly) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    sumX += p.x;
    sumY += p.y;
  }
  let best: Point = { x: sumX / poly.length, y: sumY / poly.length };
  let bestDist = distToPolygon(best, poly);

  const steps = 10;
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  for (let gx = 1; gx < steps; gx++) {
    for (let gy = 1; gy < steps; gy++) {
      const candidate = {
        x: minX + (w * gx) / steps,
        y: minY + (h * gy) / steps,
      };
      const d = distToPolygon(candidate, poly);
      if (d > bestDist) {
        bestDist = d;
        best = candidate;
      }
    }
  }
  return { x: Math.round(best.x), y: Math.round(best.y) };
}

export function buildCoastPath(
  center: Point,
  targetPts: Point[],
  radius = 34,
): { path: string; anchor: [number, number] } | null {
  if (targetPts.length === 0) return null;
  let vx = 0;
  let vy = 0;
  for (const tp of targetPts) {
    const dx = tp.x - center.x;
    const dy = tp.y - center.y;
    const d = Math.hypot(dx, dy) || 1;
    vx += dx / d;
    vy += dy / d;
  }
  const len = Math.hypot(vx, vy) || 1;
  const ux = vx / len;
  const uy = vy / len;
  const px = -uy;
  const py = ux;
  const p1 = {
    x: Math.round(center.x + ux * 12 + px * 16),
    y: Math.round(center.y + uy * 12 + py * 16),
  };
  const p2 = {
    x: Math.round(center.x + ux * radius + px * 10),
    y: Math.round(center.y + uy * radius + py * 10),
  };
  const p3 = {
    x: Math.round(center.x + ux * radius - px * 10),
    y: Math.round(center.y + uy * radius - py * 10),
  };
  const p4 = {
    x: Math.round(center.x + ux * 12 - px * 16),
    y: Math.round(center.y + uy * 12 - py * 16),
  };
  return {
    path: serializePolygonPath([p1, p2, p3, p4]),
    anchor: [
      Math.round(center.x + ux * (radius * 0.65)),
      Math.round(center.y + uy * (radius * 0.65)),
    ],
  };
}

export interface GeneratedBordersResult {
  geometry: GeometryLayer;
  provinceStyles: Record<string, ProvinceStyle>;
  fallbackReason?: string;
}

/**
 * Synthesize non-overlapping clipped Voronoi polygons for all provinces (including
 * first-class `IMPASSABLE` polygons), shared organic edges, coast sub-polygons,
 * and automatic marker/label coordinates.
 */
export function generateBordersFromGraph(
  nodes: NodeLayer,
  nodePositions: Record<string, Point>,
  existingStyles: Record<string, ProvinceStyle>,
  viewBox: MapViewBox,
  options: BorderGenOptions,
  edges?: StudioEdge[],
): GeneratedBordersResult {
  const ids = Object.keys(nodes.provinces);
  const baseBox: Point[] = [
    { x: viewBox.x, y: viewBox.y },
    { x: viewBox.x + viewBox.width, y: viewBox.y },
    { x: viewBox.x + viewBox.width, y: viewBox.y + viewBox.height },
    { x: viewBox.x, y: viewBox.y + viewBox.height },
  ];

  const provincesGeom: Record<string, ProvinceBorderGeometry> = {};
  const impassableShapes: ImpassableShape[] = [];
  const nextStyles: Record<string, ProvinceStyle> = { ...existingStyles };

  const rawCells = new Map<string, Point[]>();
  for (const pid of ids) {
    const site = nodePositions[pid];
    if (!site) continue;
    let cell = baseBox;
    for (const otherId of ids) {
      if (otherId === pid) continue;
      const otherSite = nodePositions[otherId];
      if (!otherSite) continue;
      cell = clipPolygonByHalfPlane(cell, site, otherSite);
      if (cell.length < 3) break;
    }
    rawCells.set(pid, dedupeClosePoints(cell));
  }

  const resolvedStyle =
    options.style ?? (options.smoothing === 0 ? 'classic' : 'dual');
  const dualCells =
    resolvedStyle === 'dual'
      ? buildDualGraphCells(
          nodes,
          nodePositions,
          viewBox,
          computePolylabel,
          edges,
        )
      : null;
  const sourceCells = dualCells ?? rawCells;
  const fallbackReason =
    resolvedStyle === 'dual' && !dualCells
      ? 'Dual-graph planarization failed (crossing edges or degree < 3 island nodes) — fell back to clipped Voronoi.'
      : undefined;
  const shapedCells =
    resolvedStyle === 'classic'
      ? sourceCells
      : resolvedStyle === 'atlas' || resolvedStyle === 'dual'
        ? applyFantasyAtlasBorders(sourceCells, nodes, nodePositions, viewBox, {
            ...options,
            style: resolvedStyle,
          })
        : applyFractalSharedBorders(
            sourceCells,
            nodes,
            nodePositions,
            viewBox,
            options,
          );

  for (const pid of ids) {
    const organic = shapedCells.get(pid);
    if (!organic || organic.length < 3) continue;
    const path = serializePolygonPath(organic);
    const prov = nodes.provinces[pid];

    const center = computePolylabel(organic);
    let coastPaths: Record<string, string> | undefined;
    let coastAnchors: Record<string, [number, number]> | undefined;

    if (prov.coasts.length > 0) {
      coastPaths = {};
      coastAnchors = {};
      for (const coast of prov.coasts) {
        const targets = (prov.fleetAdj[coast] ?? [])
          .map((t) => nodePositions[t.split('/')[0]])
          .filter((pt): pt is Point => Boolean(pt));
        const built = buildCoastPath(center, targets);
        if (built) {
          coastPaths[coast] = built.path;
          coastAnchors[coast] = built.anchor;
        }
      }
    }

    provincesGeom[pid] = {
      path,
      ...(coastPaths && Object.keys(coastPaths).length > 0 && { coastPaths }),
    };

    if (prov.type === 'IMPASSABLE') {
      impassableShapes.push({
        id: `impassable_${pid}`,
        kind: 'path',
        geometry: path,
      });
    }

    const prevStyle = existingStyles[pid];
    if (options.autoPlaceAnchors || !prevStyle) {
      const unit: [number, number] = [center.x, center.y];
      nextStyles[pid] = {
        unit,
        ...(prov.isSupplyCenter && {
          star: [center.x - 16, center.y - 16] as [number, number],
        }),
        ...(coastAnchors &&
          Object.keys(coastAnchors).length > 0 && { coasts: coastAnchors }),
        name: {
          x: center.x,
          y: center.y + 18,
          angle: prevStyle?.name?.angle ?? 0,
          size: prevStyle?.name?.size ?? (prov.type === 'SEA' ? 11 : 12),
        },
        ...(prevStyle?.shortName && { shortName: prevStyle.shortName }),
        ...(prevStyle?.dislodged && { dislodged: prevStyle.dislodged }),
      };
    }
  }

  return {
    geometry: { provinces: provincesGeom, impassableShapes },
    provinceStyles: nextStyles,
    ...(fallbackReason && { fallbackReason }),
  };
}

/** Move all polygon vertices within `tolerance` of `oldPt` to `newPt` across all provinces, preserving multi-polygon rings and holes. */
export function moveSharedPolygonVertex(
  geometry: GeometryLayer,
  oldPt: Point,
  newPt: Point,
  tolerance = 3,
): GeometryLayer {
  const nextProvinces: Record<string, ProvinceBorderGeometry> = {};
  const updatedImpassable: ImpassableShape[] = geometry.impassableShapes.map(
    (s) => ({ ...s }),
  );
  const rx = Number(newPt.x.toFixed(1));
  const ry = Number(newPt.y.toFixed(1));

  for (const [pid, geom] of Object.entries(geometry.provinces)) {
    const rings = parseMultiPolygonPath(geom.path);
    let changed = false;
    const nextRings = rings.map((ring) =>
      ring.map((pt) => {
        if (Math.hypot(pt.x - oldPt.x, pt.y - oldPt.y) <= tolerance) {
          changed = true;
          return { x: rx, y: ry };
        }
        return pt;
      }),
    );
    if (changed) {
      const nextPath = serializeMultiPolygonPath(nextRings);
      nextProvinces[pid] = { ...geom, path: nextPath };
      const imp = updatedImpassable.find((s) => s.id === `impassable_${pid}`);
      if (imp) imp.geometry = nextPath;
    } else {
      nextProvinces[pid] = geom;
    }
  }
  return {
    provinces: nextProvinces,
    impassableShapes: updatedImpassable,
  };
}
