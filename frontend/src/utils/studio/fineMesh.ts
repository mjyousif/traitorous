import type { MapViewBox, Point } from '../../types/mapPack';

export interface MicroCell {
  id: number;
  gx: number;
  gy: number;
  site: Point;
  center: Point;
  poly: Point[];
  neighbors: number[];
  isFrameBoundary: boolean;
}

export interface FineMesh {
  cells: MicroCell[];
  viewBox: MapViewBox;
  pitch: number;
  cols: number;
  rows: number;
  findNearestCell: (pt: Point) => number;
}

function hash2u(ix: number, iy: number, seed: number): number {
  let h =
    (Math.imul(ix, 374761393) +
      Math.imul(iy, 668265263) +
      Math.imul(seed, 1274126177)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5;
}

export function finePtKey(p: Point): string {
  return `${Math.round(p.x * 5)},${Math.round(p.y * 5)}`;
}

function roundQuant(v: number): number {
  return Math.round(v * 5) / 5;
}

function clipHalfPlane(poly: Point[], a: Point, b: Point): Point[] {
  if (poly.length < 3) return [];
  const mx = (a.x + b.x) * 0.5;
  const my = (a.y + b.y) * 0.5;
  const nx = b.x - a.x;
  const ny = b.y - a.y;
  const inside = (p: Point) => (p.x - mx) * nx + (p.y - my) * ny <= 1e-6;
  const intersect = (p1: Point, p2: Point): Point => {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const denom = dx * nx + dy * ny;
    if (Math.abs(denom) <= 1e-9) return { x: p1.x, y: p1.y };
    const t = ((mx - p1.x) * nx + (my - p1.y) * ny) / denom;
    return { x: p1.x + t * dx, y: p1.y + t * dy };
  };
  const out: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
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
}

function cleanQuantPoly(raw: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of raw) {
    const qp = { x: roundQuant(p.x), y: roundQuant(p.y) };
    const prev = out[out.length - 1];
    if (!prev || finePtKey(qp) !== finePtKey(prev)) {
      out.push(qp);
    }
  }
  if (out.length > 2 && finePtKey(out[0]) === finePtKey(out[out.length - 1])) {
    out.pop();
  }
  return out;
}

function centroidAndArea(poly: Point[]): { center: Point; area: number } {
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const cross = a.x * b.y - b.x * a.y;
    area2 += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(area2) <= 1e-4) {
    const sx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
    const sy = poly.reduce((s, p) => s + p.y, 0) / poly.length;
    return { center: { x: sx, y: sy }, area: 0 };
  }
  return {
    center: { x: cx / (3 * area2), y: cy / (3 * area2) },
    area: Math.abs(area2) * 0.5,
  };
}

/**
 * Generate a fast deterministic jittered-hex local Voronoi micro-mesh clipped cleanly
 * to `viewBox`, with bit-consistent shared corners and dual neighbor lists.
 */
export function buildFineMesh(
  viewBox: MapViewBox,
  seed: number,
  targetCells = 2000,
): FineMesh {
  const area = Math.max(1, viewBox.width * viewBox.height);
  const pitch = Math.max(10, Math.sqrt(area / (targetCells * 0.866)));
  const rowH = pitch * 0.8660254;
  const cols = Math.max(4, Math.ceil(viewBox.width / pitch) + 1);
  const rows = Math.max(4, Math.ceil(viewBox.height / rowH) + 1);
  const jitterAmp = pitch * 0.31;

  const grid: ({ gx: number; gy: number; site: Point } | null)[][] = [];
  for (let gy = 0; gy < rows; gy++) {
    const rowArr: ({ gx: number; gy: number; site: Point } | null)[] = [];
    const offset = gy % 2 === 1 ? pitch * 0.5 : 0;
    for (let gx = 0; gx < cols; gx++) {
      const bx = viewBox.x + gx * pitch + offset;
      const by = viewBox.y + gy * rowH;
      const jx = hash2u(gx, gy, seed + 11) * jitterAmp * 2;
      const jy = hash2u(gx, gy, seed + 97) * jitterAmp * 2;
      const sx = bx + jx;
      const sy = by + jy;
      if (
        sx < viewBox.x - pitch * 0.45 ||
        sx > viewBox.x + viewBox.width + pitch * 0.45 ||
        sy < viewBox.y - pitch * 0.45 ||
        sy > viewBox.y + viewBox.height + pitch * 0.45
      ) {
        rowArr.push(null);
      } else {
        rowArr.push({ gx, gy, site: { x: sx, y: sy } });
      }
    }
    grid.push(rowArr);
  }

  const minX = viewBox.x;
  const maxX = viewBox.x + viewBox.width;
  const minY = viewBox.y;
  const maxY = viewBox.y + viewBox.height;
  const cells: MicroCell[] = [];
  const gridToCell = new Int32Array(rows * cols).fill(-1);

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const entry = grid[gy][gx];
      if (!entry) continue;
      const s = entry.site;
      const rad = pitch * 2.3;
      let poly: Point[] = [
        { x: Math.max(minX, s.x - rad), y: Math.max(minY, s.y - rad) },
        { x: Math.min(maxX, s.x + rad), y: Math.max(minY, s.y - rad) },
        { x: Math.min(maxX, s.x + rad), y: Math.min(maxY, s.y + rad) },
        { x: Math.max(minX, s.x - rad), y: Math.min(maxY, s.y + rad) },
      ];

      const nearby: { site: Point; d2: number }[] = [];
      for (let dy = -2; dy <= 2; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= rows) continue;
        for (let dx = -2; dx <= 2; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = gx + dx;
          if (nx < 0 || nx >= cols) continue;
          const other = grid[ny][nx];
          if (!other) continue;
          const ddx = other.site.x - s.x;
          const ddy = other.site.y - s.y;
          nearby.push({ site: other.site, d2: ddx * ddx + ddy * ddy });
        }
      }
      nearby.sort((a, b) => a.d2 - b.d2);
      for (const n of nearby) {
        if (n.d2 < 1e-4) continue;
        poly = clipHalfPlane(poly, s, n.site);
        if (poly.length < 3) break;
      }
      const cleaned = cleanQuantPoly(poly);
      if (cleaned.length < 3) continue;
      const { center, area: cellArea } = centroidAndArea(cleaned);
      if (cellArea < 2) continue;

      const isFrameBoundary = cleaned.some(
        (p) =>
          Math.abs(p.x - minX) < 0.8 ||
          Math.abs(p.x - maxX) < 0.8 ||
          Math.abs(p.y - minY) < 0.8 ||
          Math.abs(p.y - maxY) < 0.8,
      );

      const id = cells.length;
      gridToCell[gy * cols + gx] = id;
      cells.push({
        id,
        gx,
        gy,
        site: s,
        center,
        poly: cleaned,
        neighbors: [],
        isFrameBoundary,
      });
    }
  }

  // Derive symmetric Voronoi adjacency strictly from shared micro-cell edges
  const edgeToCells = new Map<string, number[]>();
  for (const cell of cells) {
    const poly = cell.poly;
    for (let i = 0; i < poly.length; i++) {
      const ka = finePtKey(poly[i]);
      const kb = finePtKey(poly[(i + 1) % poly.length]);
      if (ka === kb) continue;
      const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const arr = edgeToCells.get(key);
      if (arr) {
        if (!arr.includes(cell.id)) arr.push(cell.id);
      } else {
        edgeToCells.set(key, [cell.id]);
      }
    }
  }
  for (const pair of edgeToCells.values()) {
    if (pair.length < 2) continue;
    for (let i = 0; i < pair.length; i++) {
      for (let j = i + 1; j < pair.length; j++) {
        const a = cells[pair[i]];
        const b = cells[pair[j]];
        if (!a.neighbors.includes(b.id)) a.neighbors.push(b.id);
        if (!b.neighbors.includes(a.id)) b.neighbors.push(a.id);
      }
    }
  }

  const findNearestCell = (pt: Point): number => {
    const gyGuess = Math.max(
      0,
      Math.min(rows - 1, Math.round((pt.y - viewBox.y) / rowH)),
    );
    const offset = gyGuess % 2 === 1 ? pitch * 0.5 : 0;
    const gxGuess = Math.max(
      0,
      Math.min(cols - 1, Math.round((pt.x - viewBox.x - offset) / pitch)),
    );
    let bestId = -1;
    let bestD2 = Number.POSITIVE_INFINITY;
    for (let dy = -2; dy <= 2; dy++) {
      const ny = gyGuess + dy;
      if (ny < 0 || ny >= rows) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const nx = gxGuess + dx;
        if (nx < 0 || nx >= cols) continue;
        const cid = gridToCell[ny * cols + nx];
        if (cid < 0) continue;
        const c = cells[cid].center;
        const d2 = (c.x - pt.x) ** 2 + (c.y - pt.y) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestId = cid;
        }
      }
    }
    if (bestId >= 0) return bestId;
    for (const cell of cells) {
      const d2 = (cell.center.x - pt.x) ** 2 + (cell.center.y - pt.y) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestId = cell.id;
      }
    }
    return bestId;
  };

  return { cells, viewBox, pitch, cols, rows, findNearestCell };
}
