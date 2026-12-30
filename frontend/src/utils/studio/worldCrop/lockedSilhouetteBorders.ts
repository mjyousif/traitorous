import { Delaunay } from 'd3-delaunay';
import polygonClipping from 'polygon-clipping';
import type {
  GeometryLayer,
  ImpassableShape,
  MapViewBox,
  Point,
  ProvinceBorderGeometry,
  ProvinceStyle,
} from '../../../types/mapPack';
import { computePolylabel } from '../polygonPaths';
import {
  buildClippedCoastPaths,
  computeShorelineCoastAnchor,
} from '../splitCoasts';
import type { BorderGenOptions } from '../studioTypes';
import { bridgeMissingLandEdges } from './bridgeMissingLandEdges';
import {
  computeGeodesicLandFlood,
  DEFAULT_COST_WEIGHTS,
  UNSEEDED_IMPASSABLE_OWNER,
} from './geodesicLandFlood';
import { extractOwnerMaskPolygons } from './ownerMaskRings';
import type { LockedSilhouetteData } from './types';

type PcRing = [number, number][];
type PcPolygon = PcRing[];
type PcMultiPolygon = PcPolygon[];

export interface LockedSilhouetteNodeInput {
  id: string;
  x: number;
  y: number;
  type: 'land' | 'sea' | 'impassable';
  isSupplyCenter: boolean;
  coasts?: string[];
  fleetAdj?: Record<string, string[]>;
}

function toClosedPcRing(ring: Point[]): PcRing {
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

function pcRingToPoints(ring: PcRing): Point[] {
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

function signedArea(ring: Point[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
  }
  return sum * 0.5;
}

function ensureWinding(ring: Point[], positive: boolean): Point[] {
  const area = signedArea(ring);
  if (positive ? area >= 0 : area <= 0) return ring;
  return [...ring].reverse();
}

function serializeRing(ring: Point[]): string {
  const fmt = (n: number) => Math.round(n * 10) / 10;
  let d = `M${fmt(ring[0].x)} ${fmt(ring[0].y)}`;
  for (let i = 1; i < ring.length; i++) {
    d += `L${fmt(ring[i].x)} ${fmt(ring[i].y)}`;
  }
  return `${d}Z`;
}

function cellPolygonToPoints(raw: [number, number][]): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i < raw.length; i++) {
    const [x, y] = raw[i];
    if (
      i === raw.length - 1 &&
      Math.hypot(x - raw[0][0], y - raw[0][1]) < 1e-6
    ) {
      continue;
    }
    pts.push({ x, y });
  }
  return pts;
}

function buildSplitCoasts(
  node: LockedSilhouetteNodeInput,
  primaryRing: Point[],
  provincePath: string,
  nodePositions?: Record<string, Point>,
  existingCoasts?: Record<string, [number, number]>,
  preserveExistingAnchors = false,
): {
  coastPaths?: Record<string, string>;
  coastAnchors?: Record<string, [number, number]>;
} {
  if (!node.coasts || node.coasts.length === 0) {
    return {};
  }
  const center = computePolylabel(primaryRing);
  const coastAnchors: Record<string, [number, number]> = {};
  for (const coast of node.coasts) {
    if (preserveExistingAnchors && existingCoasts?.[coast]) {
      coastAnchors[coast] = existingCoasts[coast];
      continue;
    }
    const targets = nodePositions
      ? (node.fleetAdj?.[coast] ?? [])
          .map((t) => nodePositions[t.split('/')[0]])
          .filter((pt): pt is Point => Boolean(pt))
      : [];
    coastAnchors[coast] = computeShorelineCoastAnchor(
      primaryRing,
      center,
      coast,
      targets,
    );
  }
  const coastPaths = buildClippedCoastPaths(
    provincePath,
    node.coasts,
    coastAnchors,
  );
  return {
    ...(Object.keys(coastPaths).length > 0 && { coastPaths }),
    ...(Object.keys(coastAnchors).length > 0 && { coastAnchors }),
  };
}

/**
 * Regenerate clean internal province borders while keeping the exact vector
 * Natural Earth coastline 100% locked.
 *
 * Uses **Weighted Fast Marching (Eikonal Cost-Distance)** strictly through land
 * pixels weighted by `admin_0` country borders, `admin_1` state/province lines,
 * rivers, and mountain/desert/glacier barriers, plus a gentle soft bias along
 * user-connected land-land edges. Each owner polygon (including enclave holes)
 * is intersected against the exact vector `landPolygons` via `polygon-clipping`.
 */
export function buildLockedSilhouetteBorders(
  viewBox: MapViewBox,
  silhouette: LockedSilhouetteData,
  nodes: LockedSilhouetteNodeInput[],
  existingStyles: Record<string, ProvinceStyle>,
  options: BorderGenOptions,
  edges?: { from: string; to: string }[],
  nodePositions?: Record<string, Point>,
): {
  geometry: GeometryLayer;
  provinceStyles: Record<string, ProvinceStyle>;
} {
  const provincesGeom: Record<string, ProvinceBorderGeometry> = {};
  const impassableShapes: ImpassableShape[] = [];
  const nextStyles: Record<string, ProvinceStyle> = { ...existingStyles };

  if (nodes.length === 0) {
    return {
      geometry: { provinces: provincesGeom, impassableShapes },
      provinceStyles: nextStyles,
    };
  }

  const { landPolygons } = silhouette;
  const borderScale = options.borderRespect / 0.75;
  const terrainScale = options.terrainFriction / 0.75;
  const edgePull = options.edgePull;
  const corridorFactor = edgePull <= 0 ? 1 : Math.max(0.2, 1 - edgePull * 0.8);
  const smoothingPasses = options.borderSmoothing;

  const bounds: [number, number, number, number] = [
    viewBox.x,
    viewBox.y,
    viewBox.x + viewBox.width,
    viewBox.y + viewBox.height,
  ];
  const fullBoxPolygon: [number, number][] = [
    [viewBox.x, viewBox.y],
    [viewBox.x + viewBox.width, viewBox.y],
    [viewBox.x + viewBox.width, viewBox.y + viewBox.height],
    [viewBox.x, viewBox.y + viewBox.height],
  ];

  const landNodes = nodes.filter((n) => n.type !== 'sea');
  const seaNodes = nodes.filter((n) => n.type === 'sea');

  const writeStyle = (
    node: LockedSilhouetteNodeInput,
    coastAnchors?: Record<string, [number, number]>,
  ) => {
    const prevStyle = existingStyles[node.id];
    if (!options.autoPlaceAnchors && prevStyle) return;
    const cx = Math.round(node.x);
    const cy = Math.round(node.y);
    nextStyles[node.id] = {
      unit: [cx, cy],
      ...(node.type === 'land' &&
        node.isSupplyCenter && {
          star: [cx - 16, cy - 16] as [number, number],
        }),
      ...(coastAnchors &&
        Object.keys(coastAnchors).length > 0 && { coasts: coastAnchors }),
      name: {
        x: cx,
        y: cy + 22,
        angle: prevStyle?.name?.angle ?? 0,
        size: prevStyle?.name?.size ?? (node.type === 'sea' ? 11 : 12),
      },
      ...(prevStyle?.shortName && { shortName: prevStyle.shortName }),
      ...(prevStyle?.dislodged && { dislodged: prevStyle.dislodged }),
    };
  };

  // Sea cells: pure convex Voronoi cells (Studio renders SEA before LAND on top).
  if (seaNodes.length > 0) {
    const seaVoronoi = Delaunay.from(
      seaNodes,
      (n) => n.x,
      (n) => n.y,
    ).voronoi(bounds);

    for (let i = 0; i < seaNodes.length; i++) {
      const node = seaNodes[i];
      const rawCell =
        seaNodes.length === 1 ? fullBoxPolygon : seaVoronoi.cellPolygon(i);
      if (!rawCell) continue;
      const cellPts = cellPolygonToPoints(rawCell);
      if (cellPts.length < 3) continue;

      provincesGeom[node.id] = {
        path: serializeRing(ensureWinding(cellPts, true)),
      };
      writeStyle(node);
    }
  }

  // Weighted Fast Marching (Eikonal) land subdivision clipped to exact vectors.
  if (landNodes.length > 0) {
    const landMultiPc: PcMultiPolygon = landPolygons.map((poly) => [
      toClosedPcRing(poly.outer),
      ...poly.holes.map(toClosedPcRing),
    ]);

    const landNodeMap = new Map(landNodes.map((n) => [n.id, n]));
    const landIndexMap = new Map(landNodes.map((n, idx) => [n.id, idx]));
    const landCorridors: [Point, Point][] = [];
    const landEdgePairs: [number, number][] = [];
    if (edges) {
      for (const e of edges) {
        const a = landNodeMap.get(e.from);
        const b = landNodeMap.get(e.to);
        if (!a || !b || a.type === 'impassable' || b.type === 'impassable') {
          continue;
        }
        const ia = landIndexMap.get(e.from);
        const ib = landIndexMap.get(e.to);
        if (ia !== undefined && ib !== undefined) {
          landEdgePairs.push([ia, ib]);
        }
        if (corridorFactor < 1) {
          landCorridors.push([
            { x: a.x, y: a.y },
            { x: b.x, y: b.y },
          ]);
        }
      }
    }

    const landPoints = landNodes.map((n) => ({ x: n.x, y: n.y }));
    const floodGrid = computeGeodesicLandFlood(
      viewBox,
      landPolygons,
      landPoints,
      260,
      {
        borderLines: silhouette.borderLines,
        admin1Lines: silhouette.admin1Lines,
        riverLines: silhouette.riverLines,
        impassableHints: silhouette.impassableHints,
        landCorridors,
      },
      {
        borderCost: DEFAULT_COST_WEIGHTS.borderCost * borderScale,
        admin1Cost: DEFAULT_COST_WEIGHTS.admin1Cost * borderScale,
        riverCost: DEFAULT_COST_WEIGHTS.riverCost * terrainScale,
        barrierCost: DEFAULT_COST_WEIGHTS.barrierCost * terrainScale,
        corridorFactor,
      },
    );

    if (edgePull > 0 && landEdgePairs.length > 0) {
      bridgeMissingLandEdges(floodGrid, landPoints, landEdgePairs);
    }

    for (let i = 0; i < landNodes.length; i++) {
      const node = landNodes[i];
      const ownerPolys = extractOwnerMaskPolygons(
        floodGrid,
        i,
        smoothingPasses,
      );
      if (ownerPolys.length === 0) continue;

      const ownerMultiPc: PcMultiPolygon = ownerPolys
        .filter((p) => p.outer.length >= 3)
        .map((p) => [
          toClosedPcRing(p.outer),
          ...p.holes.filter((h) => h.length >= 3).map(toClosedPcRing),
        ]);
      if (ownerMultiPc.length === 0) continue;

      let clippedMulti: PcMultiPolygon = [];
      try {
        clippedMulti = polygonClipping.intersection(landMultiPc, ownerMultiPc);
      } catch {
        continue;
      }

      const subpaths: string[] = [];
      let primaryRing: Point[] | null = null;
      let primaryAbsArea = -1;

      for (const outPoly of clippedMulti) {
        if (outPoly.length === 0) continue;
        const outerPts = pcRingToPoints(outPoly[0]);
        const absArea = Math.abs(signedArea(outerPts));
        if (outerPts.length < 3 || absArea < 0.5) continue;
        if (absArea > primaryAbsArea) {
          primaryAbsArea = absArea;
          primaryRing = outerPts;
        }
        subpaths.push(serializeRing(ensureWinding(outerPts, true)));
        for (let h = 1; h < outPoly.length; h++) {
          const holePts = pcRingToPoints(outPoly[h]);
          if (holePts.length >= 3 && Math.abs(signedArea(holePts)) >= 0.5) {
            subpaths.push(serializeRing(ensureWinding(holePts, false)));
          }
        }
      }
      if (subpaths.length === 0 || !primaryRing) continue;

      const path = subpaths.join('');
      const { coastPaths, coastAnchors } = buildSplitCoasts(
        node,
        primaryRing,
        path,
        nodePositions,
        existingStyles[node.id]?.coasts,
        !options.autoPlaceAnchors,
      );
      provincesGeom[node.id] = {
        path,
        ...(coastPaths && { coastPaths }),
      };
      if (node.type === 'impassable') {
        impassableShapes.push({
          id: `impassable_${node.id}`,
          kind: 'path',
          geometry: path,
        });
      }
      writeStyle(node, coastAnchors);
    }

    // Emit distant unseeded landmasses (across open water) as decorative impassable land.
    const unseededPolys = extractOwnerMaskPolygons(
      floodGrid,
      UNSEEDED_IMPASSABLE_OWNER,
      smoothingPasses,
    );
    if (unseededPolys.length > 0) {
      const unseededMultiPc: PcMultiPolygon = unseededPolys
        .filter((p) => p.outer.length >= 3)
        .map((p) => [
          toClosedPcRing(p.outer),
          ...p.holes.filter((h) => h.length >= 3).map(toClosedPcRing),
        ]);
      if (unseededMultiPc.length > 0) {
        let clippedUnseeded: PcMultiPolygon = [];
        try {
          clippedUnseeded = polygonClipping.intersection(
            landMultiPc,
            unseededMultiPc,
          );
        } catch {
          clippedUnseeded = [];
        }
        const unseededSubpaths: string[] = [];
        for (const outPoly of clippedUnseeded) {
          if (outPoly.length === 0) continue;
          const outerPts = pcRingToPoints(outPoly[0]);
          if (outerPts.length < 3 || Math.abs(signedArea(outerPts)) < 0.5) {
            continue;
          }
          unseededSubpaths.push(serializeRing(ensureWinding(outerPts, true)));
          for (let h = 1; h < outPoly.length; h++) {
            const holePts = pcRingToPoints(outPoly[h]);
            if (holePts.length >= 3 && Math.abs(signedArea(holePts)) >= 0.5) {
              unseededSubpaths.push(
                serializeRing(ensureWinding(holePts, false)),
              );
            }
          }
        }
        if (unseededSubpaths.length > 0) {
          impassableShapes.push({
            id: 'impassable_unseeded_land',
            kind: 'path',
            geometry: unseededSubpaths.join(''),
          });
        }
      }
    }
  }

  return {
    geometry: { provinces: provincesGeom, impassableShapes },
    provinceStyles: nextStyles,
  };
}
