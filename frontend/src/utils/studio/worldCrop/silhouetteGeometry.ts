import { Delaunay } from 'd3-delaunay';
import type { MapViewBox, Point } from '../../../types/mapPack';
import { RESERVED_DATC_KEYWORDS } from '../datcKeywords';
import {
  type ClippedLonLatPolygon,
  clipGeoJsonLines,
  clipGeoJsonPolygons,
} from './geoClip';
import {
  buildStandaloneCoastlineSvg,
  countPolygonVertices,
  enforceVertexBudget,
  fitViewBoxToBBox,
  linesToSvgPath,
  normalizeProjectedCoords,
  polygonsToSvgPath,
  simplifyLine,
} from './geoProject';
import type {
  CroppedSilhouette,
  GeoBBox,
  GeoJsonFeatureCollection,
  GeoProjectionKind,
  LandMaskGeoJson,
  LandMaskGeoJsonFeature,
  NaturalEarthResolution,
  ProjectedLine,
  ProjectedPolygon,
  SilhouetteEdge,
  SilhouetteMapExport,
  SilhouetteNode,
  SilhouetteNodeType,
} from './types';

export { generateVoronoiEdges } from './silhouetteEdges';

export interface BuildSilhouetteParams {
  bbox: GeoBBox;
  projection: GeoProjectionKind;
  resolution: NaturalEarthResolution;
  landData: GeoJsonFeatureCollection;
  lakesData?: GeoJsonFeatureCollection | null;
  riversData?: GeoJsonFeatureCollection | null;
  bordersData?: GeoJsonFeatureCollection | null;
  admin1Data?: GeoJsonFeatureCollection | null;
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
  lakesData = null,
  riversData = null,
  bordersData = null,
  admin1Data = null,
  glaciatedData = null,
  viewBox,
  maxVertices = 4000,
}: BuildSilhouetteParams): CroppedSilhouette {
  const resolvedViewBox = viewBox ?? fitViewBoxToBBox(bbox, projection);
  const { toViewBox } = normalizeProjectedCoords(
    bbox,
    projection,
    resolvedViewBox,
  );

  const rawLand = projectPolygons(
    clipGeoJsonPolygons(landData, bbox),
    toViewBox,
  );
  const landPolygons = enforceVertexBudget(rawLand, maxVertices);

  // Carve Natural Earth lakes out of containing land polygons as holes so
  // rendering, ray-cast classification, edge filtering, and Voronoi export
  // all treat major lakes (Great Lakes, Victoria, etc.) as water.
  if (lakesData && landPolygons.length > 0) {
    const rawLakes = projectPolygons(
      clipGeoJsonPolygons(lakesData, bbox),
      toViewBox,
    );
    const lakes = enforceVertexBudget(
      rawLakes,
      Math.max(800, Math.round(maxVertices * 0.25)),
    );
    for (const lake of lakes) {
      const sample = polygonCentroid(lake.outer);
      for (const land of landPolygons) {
        if (pointInRing(sample, land.outer)) {
          // Skip lakes already punched as holes in ne_50m_land so evenodd
          // doesn't flip them back into tan land.
          if (!land.holes.some((h) => pointInRing(sample, h))) {
            land.holes.push(lake.outer);
          }
          break;
        }
      }
    }
  }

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

  const admin1Lines: ProjectedLine[] = admin1Data
    ? clipGeoJsonLines(admin1Data, bbox)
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
  const admin1PathD = linesToSvgPath(admin1Lines);
  const impassablePathD = polygonsToSvgPath(impassableHints);

  return {
    viewBox: resolvedViewBox,
    bbox,
    projection,
    resolution,
    landPolygons,
    riverLines,
    borderLines,
    admin1Lines,
    impassableHints,
    landPathD,
    riverPathD,
    borderPathD,
    admin1PathD,
    impassablePathD,
    svgCoastline: buildStandaloneCoastlineSvg(resolvedViewBox, landPathD),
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

function buildDomainVoronoiCells(
  group: SilhouetteNode[],
  viewBox: MapViewBox,
): VoronoiPreviewCell[] {
  if (group.length === 0) return [];
  const { x, y, width, height } = viewBox;
  if (group.length === 1) {
    return [
      {
        nodeId: group[0].id,
        type: group[0].type,
        pathD: `M${x} ${y}H${x + width}V${y + height}H${x}Z`,
      },
    ];
  }
  const delaunay = Delaunay.from(
    group,
    (n) => n.x,
    (n) => n.y,
  );
  const voronoi = delaunay.voronoi([x, y, x + width, y + height]);
  const cells: VoronoiPreviewCell[] = [];
  for (let i = 0; i < group.length; i++) {
    const pathD = voronoi.renderCell(i);
    if (pathD) {
      cells.push({
        nodeId: group[i].id,
        type: group[i].type,
        pathD,
      });
    }
  }
  return cells;
}

/**
 * Compute separate land/impassable and sea Voronoi preview cells clipped to
 * `viewBox` so land clips cleanly to coastlines and sea fills every channel
 * with no un-tinted ocean gaps around islands.
 */
export function buildVoronoiCells(
  nodes: SilhouetteNode[],
  viewBox: MapViewBox,
): VoronoiPreviewCell[] {
  if (nodes.length === 0) return [];
  const landNodes = nodes.filter((n) => n.type !== 'sea');
  const seaNodes = nodes.filter((n) => n.type === 'sea');
  return [
    ...buildDomainVoronoiCells(landNodes, viewBox),
    ...buildDomainVoronoiCells(seaNodes, viewBox),
  ];
}

/**
 * Generate the next sequential DATC-safe 3-letter node ID (e.g. `NAA`, `NAB`).
 * Avoids digit-only suffixes like `N01` because Python's `'N01'.istitle()` is
 * `True`, which makes `python-diplomacy` misparse the province as fleet-only.
 */
export function nextSilhouetteNodeId(nodes: SilhouetteNode[]): string {
  const existing = new Set(nodes.map((n) => n.id));
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let i = 0; i < 26 * 26; i++) {
    const a = letters[Math.floor(i / 26)];
    const b = letters[i % 26];
    const candidate = `N${a}${b}`;
    if (!RESERVED_DATC_KEYWORDS.has(candidate) && !existing.has(candidate)) {
      return candidate;
    }
  }
  return `N${Date.now().toString(36).slice(-2).toUpperCase()}`;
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
