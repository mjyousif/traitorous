import type { Point } from '../../types/mapPack';

function serializePolygonPath(pts: Point[]): string {
  if (pts.length === 0) return '';
  return `${pts
    .map(
      (p, idx) =>
        `${idx === 0 ? 'M' : 'L'}${Number(p.x.toFixed(1))},${Number(p.y.toFixed(1))}`,
    )
    .join(' ')} Z`;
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
