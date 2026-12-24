import type {
  GeometryLayer,
  MapManifest,
  NodeLayer,
  OpeningsLayer,
  Point,
  StyleLayer,
} from '../../types/mapPack';

export const DEFAULT_STUDIO_TYPOGRAPHY: StyleLayer['typography'] = {
  LAND: { fontStyle: 'normal', fontWeight: 700, uppercase: false, halo: true },
  COAST: { fontStyle: 'normal', fontWeight: 700, uppercase: false, halo: true },
  SEA: { fontStyle: 'italic', fontWeight: 600, uppercase: true, halo: false },
  IMPASSABLE: {
    fontStyle: 'normal',
    fontWeight: 600,
    uppercase: false,
    halo: true,
  },
};

export const DEFAULT_STUDIO_THEME: StyleLayer['theme'] = {
  parchment: '#efd3b0',
  neutralFill: '#f4d7b5',
  neutralHoverFill: '#fffbeb',
  seaFill: '#9ec5d6',
  voidFill: '#2c2926',
  defaultFillOpacity: 0.48,
  defaultHoverOpacity: 0.68,
  defaultShiftOpacity: 0.54,
  renderNativeBorders: true,
  borderColor: '#2f2a24',
  borderWidth: 1.4,
  seaBorderColor: '#4b6c80',
  seaBorderWidth: 1.0,
  seaBorderDasharray: '5 4',
  impassableStripeColor: '#000000',
  impassableStripeOpacity: 0.14,
};

export type StudioWorkspaceMode = 'manual' | 'world-crop';

export type BorderWorkflowMode =
  'graph-organic' | 'mask-auto-graph' | 'mask-edge-locked';

export type TerrainBrushMode = 'none' | 'land' | 'sea' | 'impassable';

export type StudioStage = 'nodes' | 'borders' | 'style' | 'nations' | 'publish';

export type StudioTool =
  'select' | 'add-land' | 'add-sea' | 'add-impassable' | 'draw-edge' | 'delete';

export type StudioEdgeMode = 'army' | 'fleet' | 'both' | 'border';

export interface StudioEdge {
  id: string;
  from: string;
  to: string;
  mode: StudioEdgeMode;
  fromCoast?: string;
  toCoast?: string;
}

export interface StudioMeta {
  authorId: string | null;
  isPublic: boolean;
  isBundled: boolean;
  updatedAt: string | null;
  rulesLocked?: boolean;
}

export interface StudioMapSummary {
  id: string;
  name: string;
  version: string;
  authorId: string | null;
  isPublic: boolean;
  isBundled: boolean;
  powerCount: number;
  scCount: number;
  provinceCount: number;
  victoryCenters: number;
  startSeason: string;
  startYear: number;
  updatedAt: string | null;
  rulesLocked?: boolean;
}

export interface StudioMapBundle {
  manifest: MapManifest;
  nodes: NodeLayer;
  geometry: GeometryLayer;
  style: StyleLayer;
  openings?: OpeningsLayer;
}

export interface StudioMapDetailResponse extends StudioMapBundle {
  meta: StudioMeta;
}

export interface StudioMapListResponse {
  myMaps: StudioMapSummary[];
  templates: StudioMapSummary[];
}

export interface MapValidationIssue {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  provinceId?: string | null;
  powerId?: string | null;
}

export interface MapValidationStats {
  provinceCount: number;
  landCount: number;
  coastCount: number;
  seaCount: number;
  impassableCount: number;
  scCount: number;
  powerCount: number;
  unitCount: number;
  victoryCenters: number;
}

export interface MapValidationReport {
  valid: boolean;
  errors: MapValidationIssue[];
  warnings: MapValidationIssue[];
  stats: MapValidationStats;
}

export interface LockedSilhouetteDraftData {
  landPolygons: { outer: Point[]; holes: Point[][] }[];
  referenceLines: Point[][];
  borderLines?: Point[][];
  admin1Lines?: Point[][];
  riverLines?: Point[][];
  impassableHints?: { outer: Point[]; holes: Point[][] }[];
}

export interface StudioDraft {
  manifest: MapManifest;
  nodes: NodeLayer;
  geometry: GeometryLayer;
  style: StyleLayer;
  openings: OpeningsLayer;
  nodePositions: Record<string, Point>;
  /** Exact vector silhouette imported from World Crop; locks outer coastlines when regenerating internal borders. */
  lockedSilhouette?: LockedSilhouetteDraftData;
  edges: StudioEdge[];
  meta: StudioMeta;
  isNewUnsaved: boolean;
}

export type BorderStylePreset =
  'organic' | 'dual' | 'fractal' | 'atlas' | 'classic';

export interface BorderGenOptions {
  smoothing: number;
  organicJitter: number;
  seed: number;
  autoPlaceAnchors: boolean;
  style?: BorderStylePreset;
  workflowMode?: BorderWorkflowMode;
  coastRoughness?: number;
  inlandMeander?: number;
  curveSmoothing?: number;
  straightSeaLanes?: boolean;
  /** Locked-silhouette Eikonal tuning (`0..1`). */
  borderRespect?: number;
  terrainFriction?: number;
  edgePull?: number;
  borderSmoothing?: number;
}

export type FlagPattern =
  | 'vertical-tricolor'
  | 'horizontal-tricolor'
  | 'bicolor-horizontal'
  | 'nordic-cross'
  | 'saltire'
  | 'canton';

export type FlagEmblem = 'none' | 'star' | 'crown' | 'shield';

export interface FlagPresetConfig {
  pattern: FlagPattern;
  primaryColor: string;
  secondaryColor: string;
  tertiaryColor: string;
  emblem: FlagEmblem;
  emblemColor: string;
}

export interface StudioLayerVisibility {
  graph: boolean;
  borders: boolean;
  art: boolean;
  markers: boolean;
  labels: boolean;
}
