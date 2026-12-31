import polygonClipping from 'polygon-clipping';
import type { MapViewBox, Point } from '../../types/mapPack';
import { parseMultiPolygonPath } from './polygonPaths';

export type PcRing = [number, number][];
export type PcPolygon = PcRing[];
export type PcMultiPolygon = PcPolygon[];

export function toClosedPcRing(ring: Point[]): PcRing {
  const out: PcRing = ring.map((p) => [p.x, p.y]);
  if (out.length > 0) {
    const first = out[0];
    const last = out[out.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      out.push([first[0], first[1]]);
    }
  }
  return out;
}

export function pcRingToPoints(ring: PcRing): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = ring[i];
    if (
      i === ring.length - 1 &&
      Math.hypot(x - ring[0][0], y - ring[0][1]) < 1e-6
    ) {
      continue;
    }
    pts.push({ x, y });
  }
  return pts;
}

export function signedArea(ring: Point[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
  }
  return sum * 0.5;
}

export function ensureWinding(ring: Point[], positive: boolean): Point[] {
  const area = signedArea(ring);
  if (positive ? area >= 0 : area <= 0) return ring;
  return [...ring].reverse();
}

export function serializeRing(ring: Point[]): string {
  const fmt = (n: number) => Math.round(n * 10) / 10;
  let d = `M${fmt(ring[0].x)} ${fmt(ring[0].y)}`;
  for (let i = 1; i < ring.length; i++) {
    d += `L${fmt(ring[i].x)} ${fmt(ring[i].y)}`;
  }
  return `${d}Z`;
}

export function viewBoxToMultiPc(vb: MapViewBox): PcMultiPolygon {
  return [
    [
      [
        [vb.x, vb.y],
        [vb.x + vb.width, vb.y],
        [vb.x + vb.width, vb.y + vb.height],
        [vb.x, vb.y + vb.height],
        [vb.x, vb.y],
      ],
    ],
  ];
}

export function pathToMultiPc(pathD: string): PcMultiPolygon {
  const rings = parseMultiPolygonPath(pathD).filter((r) => r.length >= 3);
  if (rings.length === 0) return [];
  const polys: PcMultiPolygon = rings.map((r) => [toClosedPcRing(r)]);
  try {
    return polygonClipping.union(polys[0], ...polys.slice(1));
  } catch {
    return polys;
  }
}

export function serializeMultiPc(multi: PcMultiPolygon): {
  path: string;
  primaryRing: Point[] | null;
  totalArea: number;
} {
  const parsed = multi
    .filter((poly) => poly.length > 0)
    .map((poly) => {
      const outerPts = pcRingToPoints(poly[0]);
      const outerArea = Math.abs(signedArea(outerPts));
      return { poly, outerPts, outerArea };
    })
    .filter(
      ({ outerPts, outerArea }) => outerPts.length >= 3 && outerArea >= 1,
    );

  let primaryRing: Point[] | null = null;
  let primaryAbsArea = -1;
  for (const item of parsed) {
    if (item.outerArea > primaryAbsArea) {
      primaryAbsArea = item.outerArea;
      primaryRing = item.outerPts;
    }
  }

  const subpaths: string[] = [];
  let totalArea = 0;

  for (const { poly, outerPts, outerArea } of parsed) {
    // Drop tiny accidental clip slivers (< 60 sq units and < 3% of the main landmass)
    // when brushing across a neighboring coast or border.
    if (outerArea < 60 && outerArea < primaryAbsArea * 0.03) {
      continue;
    }
    let netPolyArea = outerArea;
    subpaths.push(serializeRing(ensureWinding(outerPts, true)));
    for (let h = 1; h < poly.length; h++) {
      const holePts = pcRingToPoints(poly[h]);
      const holeArea = Math.abs(signedArea(holePts));
      if (holePts.length >= 3 && holeArea >= 1) {
        netPolyArea -= holeArea;
        subpaths.push(serializeRing(ensureWinding(holePts, false)));
      }
    }
    totalArea += Math.max(0, netPolyArea);
  }

  return {
    path: subpaths.join(''),
    primaryRing,
    totalArea,
  };
}

export function pointInRing(pt: Point, ring: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
