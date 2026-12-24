import type { MapViewBox, Point } from '../../../types/mapPack';
import { pointInRing } from './silhouetteGeometry';
import type { ProjectedLine, ProjectedPolygon } from './types';

export class MinHeap {
  private nodes: number[] = [];
  private costs: number[] = [];

  get size() {
    return this.nodes.length;
  }

  push(node: number, cost: number) {
    this.nodes.push(node);
    this.costs.push(cost);
    this.siftUp(this.nodes.length - 1);
  }

  pop(): [number, number] | null {
    if (this.nodes.length === 0) return null;
    const topNode = this.nodes[0];
    const topCost = this.costs[0];
    const lastNode = this.nodes.pop()!;
    const lastCost = this.costs.pop()!;
    if (this.nodes.length > 0) {
      this.nodes[0] = lastNode;
      this.costs[0] = lastCost;
      this.siftDown(0);
    }
    return [topNode, topCost];
  }

  private siftUp(i: number) {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.costs[i] >= this.costs[p]) break;
      [this.nodes[i], this.nodes[p]] = [this.nodes[p], this.nodes[i]];
      [this.costs[i], this.costs[p]] = [this.costs[p], this.costs[i]];
      i = p;
    }
  }

  private siftDown(i: number) {
    const n = this.nodes.length;
    while (true) {
      const l = i * 2 + 1;
      const r = l + 1;
      let s = i;
      if (l < n && this.costs[l] < this.costs[s]) s = l;
      if (r < n && this.costs[r] < this.costs[s]) s = r;
      if (s === i) break;
      [this.nodes[i], this.nodes[s]] = [this.nodes[s], this.nodes[i]];
      [this.costs[i], this.costs[s]] = [this.costs[s], this.costs[i]];
      i = s;
    }
  }
}

export interface IndexedPolygon {
  poly: ProjectedPolygon;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function indexPolygons(polys: ProjectedPolygon[]): IndexedPolygon[] {
  return polys.map((poly) => {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const p of poly.outer) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { poly, minX, minY, maxX, maxY };
  });
}

export function isPointInIndexedPolygons(
  pt: Point,
  indexed: IndexedPolygon[],
): boolean {
  for (let i = 0; i < indexed.length; i++) {
    const entry = indexed[i];
    if (
      pt.x < entry.minX ||
      pt.x > entry.maxX ||
      pt.y < entry.minY ||
      pt.y > entry.maxY
    ) {
      continue;
    }
    if (!pointInRing(pt, entry.poly.outer)) continue;
    let inHole = false;
    for (let h = 0; h < entry.poly.holes.length; h++) {
      if (pointInRing(pt, entry.poly.holes[h])) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

export function rasterizeLineCost(
  cost: Float32Array,
  width: number,
  height: number,
  viewBox: MapViewBox,
  lines: ProjectedLine[],
  penalty: number,
) {
  if (penalty <= 0 || lines.length === 0) return;
  const stepX = viewBox.width / width;
  const stepY = viewBox.height / height;
  const target = 1 + penalty;

  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const x0 = (a.x - viewBox.x) / stepX;
      const y0 = (a.y - viewBox.y) / stepY;
      const x1 = (b.x - viewBox.x) / stepX;
      const y1 = (b.y - viewBox.y) / stepY;
      const steps = Math.max(
        1,
        Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 1.5),
      );
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const gx = Math.floor(x0 + (x1 - x0) * t);
        const gy = Math.floor(y0 + (y1 - y0) * t);
        if (gx >= 0 && gx < width && gy >= 0 && gy < height) {
          const idx = gy * width + gx;
          if (target > cost[idx]) cost[idx] = target;
        }
      }
    }
  }
}

export function rasterizeCorridorBias(
  cost: Float32Array,
  isLand: Uint8Array,
  width: number,
  height: number,
  viewBox: MapViewBox,
  corridors: [Point, Point][],
  factor: number,
) {
  if (corridors.length === 0 || factor >= 1) return;
  const stepX = viewBox.width / width;
  const stepY = viewBox.height / height;
  const stamped = new Uint8Array(width * height);
  for (const [a, b] of corridors) {
    const x0 = (a.x - viewBox.x) / stepX;
    const y0 = (a.y - viewBox.y) / stepY;
    const x1 = (b.x - viewBox.x) / stepX;
    const y1 = (b.y - viewBox.y) / stepY;
    const steps = Math.max(
      1,
      Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 1.5),
    );
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = Math.floor(x0 + (x1 - x0) * t);
      const cy = Math.floor(y0 + (y1 - y0) * t);
      for (let dy = -1; dy <= 1; dy++) {
        const gy = cy + dy;
        if (gy < 0 || gy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const gx = cx + dx;
          if (gx < 0 || gx >= width) continue;
          const idx = gy * width + gx;
          if (!isLand[idx] || stamped[idx]) continue;
          stamped[idx] = 1;
          cost[idx] = Math.max(0.4, cost[idx] * factor);
        }
      }
    }
  }
}
