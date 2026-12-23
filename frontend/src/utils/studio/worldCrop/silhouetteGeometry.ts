import { Delaunay } from 'd3-delaunay';
import type { MapViewBox, Point } from '../../../types/mapPack';
import {
  type ClippedLonLatPolygon,
  clipGeoJsonLines,
  clipGeoJsonPolygons,
} from './geoClip';
import {
  buildStandaloneCoastlineSvg,
  countPolygonVertices,
  enforceVertexBudget,
  linesToSvgPath,
  normalizeProjectedCoords,
  polygonsToSvgPath,
  simplifyLine,
} from './geoProject';
import {
  type CroppedSilhouette,
  DEFAULT_VIEWBOX,
  type GeoBBox,
  type GeoJsonFeatureCollection,
  type GeoProjectionKind,
  type LandMaskGeoJson,
  type LandMaskGeoJsonFeature,
  type NaturalEarthResolution,
  type ProjectedLine,
  type ProjectedPolygon,
  type SilhouetteEdge,
  type SilhouetteMapExport,
  type SilhouetteNode,
  type SilhouetteNodeType,
} from './types';

export interface BuildSilhouetteParams {
  bbox: GeoBBox;
  projection: GeoProjectionKind;
  resolution: NaturalEarthResolution;
  landData: GeoJsonFeatureCollection;
  riversData?: GeoJsonFeatureCollection | null;
  bordersData?: GeoJsonFeatureCollection | null;
  glaciatedData?: GeoJsonFeatureCollection | null;
  viewBox?: MapViewBox;
  maxVertices?: number;
}

function projectPolygons(
  clipped: ClippedLonLatPolygon[],
  toViewBox: (c: [number, number]) => Point,
): ProjectedPolygon[] {
  return clipped
    .map((poly) => ({
      outer: poly.outer.map(toViewBox),
      holes: poly.holes.map((hole) => hole.map(toViewBox)),
    }))
    .filter((poly) => poly.outer.length >= 3);
}

function closeCoords(ring: Point[]): [number, number][] {
  if (ring.length === 0) return [];
  const coords = ring.map((p) => [p.x, p.y] as [number, number]);
  const first = coords[0];
  const last = coords[coords.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    coords.push([first[0], first[1]]);
  }
  return coords;
}

function buildLandMaskGeoJson(
  landPolygons: ProjectedPolygon[],
): LandMaskGeoJson {
  const features: LandMaskGeoJsonFeature[] = landPolygons
    .filter((poly) => poly.outer.length >= 3)
    .map((poly) => ({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          closeCoords(poly.outer),
          ...poly.holes.filter((h) => h.length >= 3).map(closeCoords),
        ],
      },
      properties: { kind: 'land' },
    }));
  return { type: 'FeatureCollection', features };
}

/**
 * Full client-side Natural Earth crop -> local projection -> vertex budget
 * simplification -> normalized SVG coastline + GeoJSON land mask pipeline.
 */
export function buildCroppedSilhouette({
  bbox,
  projection,
  resolution,
  landData,
  riversData = null,
  bordersData = null,
  glaciatedData = null,
  viewBox = DEFAULT_VIEWBOX,
  maxVertices = 4000,
}: BuildSilhouetteParams): CroppedSilhouette {
  const { toViewBox } = normalizeProjectedCoords(bbox, projection, viewBox);

  const rawLand = projectPolygons(
    clipGeoJsonPolygons(landData, bbox),
    toViewBox,
  );
  const landPolygons = enforceVertexBudget(rawLand, maxVertices);

  const riverLines: ProjectedLine[] = riversData
    ? clipGeoJsonLines(riversData, bbox)
        .map((line) => simplifyLine(line.map(toViewBox), 0.75))
        .filter((line) => line.length >= 2)
    : [];

  const borderLines: ProjectedLine[] = bordersData
    ? clipGeoJsonLines(bordersData, bbox)
        .map((line) => simplifyLine(line.map(toViewBox), 0.75))
        .filter((line) => line.length >= 2)
    : [];

  const rawGlaciated = glaciatedData
    ? projectPolygons(clipGeoJsonPolygons(glaciatedData, bbox), toViewBox)
    : [];
  const impassableHints = enforceVertexBudget(rawGlaciated, 1200);

  const landPathD = polygonsToSvgPath(landPolygons);
  const riverPathD = linesToSvgPath(riverLines);
  const borderPathD = linesToSvgPath(borderLines);
  const impassablePathD = polygonsToSvgPath(impassableHints);

  return {
    viewBox,
    bbox,
    projection,
    resolution,
    landPolygons,
    riverLines,
    borderLines,
    impassableHints,
    landPathD,
    riverPathD,
    borderPathD,
    impassablePathD,
    svgCoastline: buildStandaloneCoastlineSvg(viewBox, landPathD),
    landMaskGeoJson: buildLandMaskGeoJson(landPolygons),
    vertexCount: countPolygonVertices(landPolygons),
  };
}

/** Ray-casting point-in-polygon check for a single ring. */
export function pointInRing(pt: Point, ring: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    if (
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

/** Classify a canvas point as `'land'` or `'sea'` against clipped land polygons (respecting holes). */
export function classifyPointInLandMask(
  pt: Point,
  landPolygons: ProjectedPolygon[],
): 'land' | 'sea' {
  for (const poly of landPolygons) {
    if (!pointInRing(pt, poly.outer)) continue;
    const inHole = poly.holes.some((hole) => pointInRing(pt, hole));
    if (!inHole) return 'land';
  }
  return 'sea';
}

/** Return true if `pt` falls inside any suggested impassable hint polygon. */
export function isPointInHintPolygons(
  pt: Point,
  hints: ProjectedPolygon[],
): boolean {
  return classifyPointInLandMask(pt, hints) === 'land';
}

/** Compute the centroid of a polygon ring (falling back to vertex average if zero-area). */
export function polygonCentroid(ring: Point[]): Point {
  if (ring.length === 0) return { x: 0, y: 0 };
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const cross = ring[j].x * ring[i].y - ring[i].x * ring[j].y;
    area2 += cross;
    cx += (ring[j].x + ring[i].x) * cross;
    cy += (ring[j].y + ring[i].y) * cross;
  }
  if (Math.abs(area2) > 1e-6) {
    return { x: cx / (3 * area2), y: cy / (3 * area2) };
  }
  const sum = ring.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), {
    x: 0,
    y: 0,
  });
  return { x: sum.x / ring.length, y: sum.y / ring.length };
}

export interface VoronoiPreviewCell {
  nodeId: string;
  type: SilhouetteNodeType;
  pathD: string;
}

/** Compute Voronoi preview cells clipped to the viewBox bounds using `d3-delaunay`. */
export function buildVoronoiCells(
  nodes: SilhouetteNode[],
  viewBox: MapViewBox,
): VoronoiPreviewCell[] {
  if (nodes.length === 0) return [];
  if (nodes.length === 1) {
    const { x, y, width, height } = viewBox;
    return [
      {
        nodeId: nodes[0].id,
        type: nodes[0].type,
        pathD: `M${x} ${y}H${x + width}V${y + height}H${x}Z`,
      },
    ];
  }
  const delaunay = Delaunay.from(
    nodes,
    (n) => n.x,
    (n) => n.y,
  );
  const voronoi = delaunay.voronoi([
    viewBox.x,
    viewBox.y,
    viewBox.x + viewBox.width,
    viewBox.y + viewBox.height,
  ]);
  const cells: VoronoiPreviewCell[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const pathD = voronoi.renderCell(i);
    if (pathD) {
      cells.push({
        nodeId: nodes[i].id,
        type: nodes[i].type,
        pathD,
      });
    }
  }
  return cells;
}

/** Generate the next sequential unique node ID (e.g. `N01`, `N02`). */
export function nextSilhouetteNodeId(nodes: SilhouetteNode[]): string {
  const existing = new Set(nodes.map((n) => n.id));
  for (let i = 1; i <= 999; i++) {
    const candidate = `N${String(i).padStart(2, '0')}`;
    if (!existing.has(candidate)) return candidate;
  }
  return `N${Date.now()}`;
}

/** Emit the clean serializable output contract for downstream map authoring. */
export function buildSilhouetteExport(
  silhouette: CroppedSilhouette,
  nodes: SilhouetteNode[],
  edges: SilhouetteEdge[],
): SilhouetteMapExport {
  return {
    viewBox: silhouette.viewBox,
    bbox: silhouette.bbox,
    projection: silhouette.projection,
    resolution: silhouette.resolution,
    svgCoastline: silhouette.svgCoastline,
    landMaskGeoJson: silhouette.landMaskGeoJson,
    nodes: nodes.map((n) => ({
      id: n.id,
      x: Math.round(n.x * 10) / 10,
      y: Math.round(n.y * 10) / 10,
      type: n.type,
      is_supply_center: n.type === 'land' ? Boolean(n.is_supply_center) : false,
    })),
    edges: edges.map(([a, b]) => [a, b]),
  };
}
