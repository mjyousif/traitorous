import type {
  GeometryLayer,
  MapManifest,
  NodeLayer,
  OpeningsLayer,
  Point,
  StyleLayer,
} from '../../types/mapPack';
import type { LockedSilhouetteData } from './worldCrop/types';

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

/** `world-crop` covers the Crop step, `manual` every step after it. */
export type StudioWorkspaceMode = 'manual' | 'world-crop';

export type StudioStage = 'provinces' | 'cartography' | 'nations' | 'publish';

export type StudioTool =
  | 'select'
  | 'draw-land'
  | 'draw-sea'
  | 'draw-impassable'
  | 'magic-wand'
  | 'split'
  | 'erase-island'
  | 'draw-edge'
  | 'delete';

export type BorderOverlapMode = 'flush' | 'carve';

export interface StudioReferenceUnderlayVisibility {
  coastline: boolean;
  rivers: boolean;
  borders: boolean;
  admin1: boolean;
}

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

export interface StudioDraft {
  manifest: MapManifest;
  nodes: NodeLayer;
  geometry: GeometryLayer;
  style: StyleLayer;
  openings: OpeningsLayer;
  nodePositions: Record<string, Point>;
  /**
   * The coastline borders are drawn inside. Rebuilt from `geometry.crop` when a map is opened,
   * and missing for maps made before world cropping.
   */
  lockedSilhouette?: LockedSilhouetteData;
  edges: StudioEdge[];
  meta: StudioMeta;
  isNewUnsaved: boolean;
}

export interface BorderGenOptions {
  autoPlaceAnchors: boolean;
  /** How closely borders follow country and province lines (`0..1`). */
  borderRespect: number;
  /** How closely borders follow rivers and mountains (`0..1`). */
  terrainFriction: number;
  /** How far connected provinces reach toward each other (`0..1`). */
  edgePull: number;
  borderSmoothing: number;
}

export const DEFAULT_BORDER_OPTIONS: BorderGenOptions = {
  autoPlaceAnchors: true,
  borderRespect: 0.75,
  terrainFriction: 0.75,
  edgePull: 0.55,
  borderSmoothing: 3,
};

export interface StudioLayerVisibility {
  graph: boolean;
  borders: boolean;
  art: boolean;
  markers: boolean;
  labels: boolean;
}
