import type {
  GeoBBox,
  MapViewBox,
  NaturalEarthResolution,
  Point,
} from '../../../types/mapPack';

export type { GeoBBox, NaturalEarthResolution };

export type GeoProjectionKind = 'equirectangular';

export type LonLat = [number, number];

export type GeoJsonGeometry =
  | { type: 'Polygon'; coordinates: LonLat[][] }
  | { type: 'MultiPolygon'; coordinates: LonLat[][][] }
  | { type: 'LineString'; coordinates: LonLat[] }
  | { type: 'MultiLineString'; coordinates: LonLat[][] };

export interface GeoJsonFeature {
  type: 'Feature';
  geometry: GeoJsonGeometry;
  properties?: Record<string, unknown>;
}

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  features: GeoJsonFeature[];
}

export interface ProjectedPolygon {
  outer: Point[];
  holes: Point[][];
}

export type ProjectedLine = Point[];

/** The cropped coastline, and the real-world lines that borders inside it follow. */
export interface LockedSilhouetteData {
  landPolygons: ProjectedPolygon[];
  borderLines?: ProjectedLine[];
  admin1Lines?: ProjectedLine[];
  riverLines?: ProjectedLine[];
  impassableHints?: ProjectedPolygon[];
}

export type SilhouetteNodeType = 'land' | 'sea' | 'impassable';

export interface SilhouetteNode {
  id: string;
  name?: string;
  x: number;
  y: number;
  type: SilhouetteNodeType;
  is_supply_center: boolean;
  homePower?: string | null;
  startUnit?: 'A' | 'F';
  startCoast?: string;
  coasts?: string[];
  manualTypeOverride?: boolean;
}

export type SilhouetteEdge = [string, string];

export interface LandMaskGeoJsonFeature {
  type: 'Feature';
  geometry: {
    type: 'Polygon';
    coordinates: [number, number][][];
  };
  properties: {
    kind: 'land';
  };
}

export interface LandMaskGeoJson {
  type: 'FeatureCollection';
  features: LandMaskGeoJsonFeature[];
}

export interface CroppedSilhouette {
  viewBox: MapViewBox;
  bbox: GeoBBox;
  projection: GeoProjectionKind;
  resolution: NaturalEarthResolution;
  landPolygons: ProjectedPolygon[];
  riverLines: ProjectedLine[];
  borderLines: ProjectedLine[];
  admin1Lines: ProjectedLine[];
  impassableHints: ProjectedPolygon[];
  landPathD: string;
  riverPathD: string;
  borderPathD: string;
  admin1PathD: string;
  impassablePathD: string;
  svgCoastline: string;
  landMaskGeoJson: LandMaskGeoJson;
  vertexCount: number;
}

export interface SilhouetteMapExportNode {
  id: string;
  x: number;
  y: number;
  type: SilhouetteNodeType;
  is_supply_center: boolean;
}

export interface SilhouetteMapExport {
  viewBox: MapViewBox;
  bbox: GeoBBox;
  projection: GeoProjectionKind;
  resolution: NaturalEarthResolution;
  svgCoastline: string;
  landMaskGeoJson: LandMaskGeoJson;
  nodes: SilhouetteMapExportNode[];
  edges: SilhouetteEdge[];
}

export const DEFAULT_VIEWBOX: MapViewBox = {
  x: 0,
  y: 0,
  width: 1200,
  height: 900,
};

export const DEFAULT_BBOX: GeoBBox = {
  minLon: -10,
  minLat: 30,
  maxLon: 40,
  maxLat: 48,
};

export interface RegionPreset {
  id: string;
  label: string;
  bbox: GeoBBox;
}

export const REGION_PRESETS: RegionPreset[] = [
  {
    id: 'europe',
    label: 'Europe (1901)',
    bbox: { minLon: -12, minLat: 34, maxLon: 44, maxLat: 63 },
  },
  {
    id: 'mediterranean',
    label: 'Mediterranean',
    bbox: { minLon: -10, minLat: 30, maxLon: 40, maxLat: 48 },
  },
  {
    id: 'british-isles',
    label: 'British Isles',
    bbox: { minLon: -12, minLat: 49, maxLon: 4, maxLat: 61 },
  },
  {
    id: 'scandinavia',
    label: 'Scandinavia',
    bbox: { minLon: 2, minLat: 54, maxLon: 33, maxLat: 72 },
  },
  {
    id: 'japan',
    label: 'Japan',
    bbox: { minLon: 127, minLat: 30, maxLon: 147, maxLat: 46 },
  },
  {
    id: 'caribbean',
    label: 'Caribbean',
    bbox: { minLon: -88, minLat: 9, maxLon: -58, maxLat: 26 },
  },
  {
    id: 'great-lakes',
    label: 'North America East',
    bbox: { minLon: -95, minLat: 32, maxLon: -64, maxLat: 52 },
  },
];
