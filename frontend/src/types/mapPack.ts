import type { Power, PowerMeta, ProvinceType } from './diplomacy';
import type { MapTheme, NameTypography } from './mapLook';

export interface Point {
  x: number;
  y: number;
}

export interface MapViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ArtLayerAlignment {
  offsetX?: number;
  offsetY?: number;
  scale?: number;
  opacity?: number;
  blendMode?: string | null;
}

export interface ArtLayerRef extends ArtLayerAlignment {
  kind: 'svg' | 'image';
  asset: string;
  /**
   * Set when the image also comes twice as sharp, in squares this many map units wide, for
   * close-ups: `light.webp` in `light/<column>-<row>.webp`, counted from the top left.
   */
  tileSize?: number | null;
}

export interface MapArtLayers {
  defs?: ArtLayerRef;
  background?: ArtLayerRef;
  /** Over the province fills, under `foreground`: paper grain and other textures. */
  overlay?: ArtLayerRef;
  foreground?: ArtLayerRef;
  /** The light on the land, laid over the painted owners' colours (`theme.landPaint`). */
  light?: ArtLayerRef;
  /** Borders between land provinces, inked by who holds each side (`theme.landBorders`). */
  borders?: ArtLayerRef;
  /** Where snow lies in each season, as an image's transparency (`theme.landPaint`). */
  snowSpring?: ArtLayerRef;
  snowFall?: ArtLayerRef;
  snowWinter?: ArtLayerRef;
}

export interface MapLayerRefs {
  nodes: string;
  geometry: string;
  style: string;
  openings?: string;
  art: MapArtLayers;
  flags?: Record<string, ArtLayerRef>;
}

/**
 * What a look changes in `style.json`. Each entry is laid over the pack's own value
 * (`applySkinStyle`); province placements and coast tags never change with the look.
 */
export interface MapSkinStylePatch {
  theme?: Partial<MapTheme>;
  typography?: Partial<Record<ProvinceType, Partial<NameTypography>>>;
  powers?: Partial<Record<Power, Partial<PowerStyle>>>;
}

/** One look a player can pick for a map: art slots that replace the pack's, and a style patch. */
export interface MapSkin {
  id: string;
  name: string;
  /** Interface themes (`DisplayPrefs.theme`) this look is made for. A theme draws the map in the
   * first look that names it, until the player picks one (`DisplayPrefs.mapLook`). */
  themes?: string[];
  art?: MapArtLayers;
  style?: MapSkinStylePatch;
}

export interface MapManifest {
  schemaVersion: number;
  id: string;
  version: string;
  name: string;
  viewBox: MapViewBox;
  victoryCenters: number;
  startSeason: string;
  startYear: number;
  layers: MapLayerRefs;
  /** The looks a player can pick for this map. */
  skins?: MapSkin[];
  /** The look a player sees until they pick one; absent means the pack's own art and style. */
  defaultSkin?: string | null;
}

export interface PowerIdentity {
  id: Power;
  name: string;
  shortName: string;
  adjective: string;
}

export interface ProvinceNodeDef {
  id: string;
  name: string;
  type: ProvinceType;
  isSupplyCenter: boolean;
  homePower: Power | null;
  coasts: string[];
  armyAdj: string[];
  fleetAdj: Record<string, string[]>;
}

export interface StartingUnitDef {
  id: string;
  power: Power;
  unitType: 'A' | 'F';
  province: string;
  coast: string | null;
}

export interface NodeLayer {
  powers: PowerIdentity[];
  provinces: Record<string, ProvinceNodeDef>;
  startingUnits: StartingUnitDef[];
}

export interface ProvinceBorderGeometry {
  path: string;
  hitPath?: string;
  coastPaths?: Record<string, string>;
}

export interface ImpassableShape {
  id: string;
  kind: 'path' | 'polygon';
  geometry: string;
  transform?: string;
}

export interface GeoBBox {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}

export type NaturalEarthResolution = '110m' | '50m' | '10m';

/** Natural Earth reference lines a crop can load besides its land and lakes. */
export type MapCropLayer = 'rivers' | 'borders' | 'admin1' | 'glaciated';

/** The world crop a map was drawn from, so Studio can rebuild its exact coastline. */
export interface MapCropSource {
  bbox: GeoBBox;
  resolution: NaturalEarthResolution;
  maxVertices: number;
  layers: MapCropLayer[];
}

export interface GeometryLayer {
  provinces: Record<string, ProvinceBorderGeometry>;
  impassableShapes: ImpassableShape[];
  crop?: MapCropSource | null;
}

/** Lines laid over a power's territory fill. */
export interface HatchPatternDef {
  kind?: 'hatch';
  angle?: number;
  spacing?: number;
  width?: number;
  /** Defaults to the power's `borderColor`. */
  color?: string | null;
  opacity?: number;
}

export type FlagPattern =
  | 'vertical-tricolor'
  | 'horizontal-tricolor'
  | 'bicolor-horizontal'
  | 'nordic-cross'
  | 'saltire'
  | 'canton';

export type FlagEmblem = 'none' | 'star' | 'crown' | 'shield';

/** A flag picked in Map Studio's designer, drawn by `map/flagSvg.ts`. */
export interface FlagDesign {
  pattern: FlagPattern;
  primaryColor: string;
  secondaryColor: string;
  tertiaryColor: string;
  emblem: FlagEmblem;
  emblemColor: string;
}

export interface PowerStyle {
  color: string;
  fillColor: string;
  borderColor: string;
  lightBg: string;
  uiColor?: string;
  flag?: ArtLayerRef;
  /** Drawn in place of `flag` when set. */
  flagDesign?: FlagDesign | null;
  fillOpacity?: number;
  hoverOpacity?: number;
  shiftOpacity?: number;
  /** Lines drawn over the power's fill; absent is a plain tint. */
  pattern?: HatchPatternDef | null;
  /** Colour of the power's move arrows; defaults to `color`. */
  arrowColor?: string | null;
  /** Colour of the power's `territoryWash`; defaults to `fillColor`. */
  washColor?: string | null;
}

export interface MapNameWrap {
  after: number;
  leading: number;
  size2?: number;
  spacing2?: number;
}

export interface MapNamePlacement {
  x: number;
  y: number;
  angle: number;
  size: number;
  spacing?: number;
  wrap?: MapNameWrap;
  /** Map-unit shift [dx, dy] applied only when the abbreviation is shown. */
  abbreviationOffset?: [number, number];
  /** Angle used in place of `angle` only when the abbreviation is shown. */
  abbreviationAngle?: number;
  /** For names set on curves (`typography.curved`): how far the middle of the name falls below
   * its ends, in map units (negative rises above them). */
  bend?: number;
  /** The letter spacing that goes with `bend`. */
  bendSpacing?: number;
}

export interface ProvinceStyle {
  unit: [number, number];
  star?: [number, number];
  dislodged?: [number, number];
  coasts?: Record<string, [number, number]>;
  name?: MapNamePlacement;
  shortName?: string;
}

export interface CoastTag {
  id: string;
  text: string;
  svg: string;
}

export interface StyleLayer {
  theme: MapTheme;
  typography: Record<ProvinceType, NameTypography>;
  powers: Record<Power, PowerStyle>;
  provinces: Record<string, ProvinceStyle>;
  coastTags: CoastTag[];
}

export interface OpeningSource {
  title: string;
  author: string;
  url: string;
}

export type OpeningApproach =
  'standard' | 'defensive' | 'flexible' | 'aggressive' | 'gambit';

export const OPENING_APPROACHES: OpeningApproach[] = [
  'standard',
  'defensive',
  'flexible',
  'aggressive',
  'gambit',
];

export interface OpeningRelation {
  kind: 'against' | 'with';
  power: Power;
}

export interface Opening {
  id: string;
  power: Power;
  name: string;
  orders: string[];
  approach: OpeningApproach;
  relations: OpeningRelation[];
  popularity: number | null;
  strengths: string[];
  weaknesses: string[];
  followUp?: string;
  sources: OpeningSource[];
}

export interface OpeningsLayer {
  openings: Opening[];
}

export interface ProvinceGeometry {
  id: string;
  path: string;
  hitPath?: string;
  unitPos: Point;
  labelPos: Point;
  scPos?: Point;
  dislodgedPos?: Point;
  coastPositions?: Record<string, Point>;
  coastPaths?: Record<string, string>;
}

export interface ProvinceLayout {
  unit: Point;
  star?: Point;
  dislodged?: Point;
  name?: MapNamePlacement;
}

export type MapLayout = Record<string, ProvinceLayout>;

export type LoadedArtAsset =
  | { kind: 'svg'; svg: string; alignment?: ArtLayerAlignment }
  | {
      kind: 'image';
      url: string;
      alignment?: ArtLayerAlignment;
      /** Its close-up squares' width in map units (`ArtLayerRef.tileSize`). */
      tileSize?: number;
    };

export type LoadedFlagAsset = LoadedArtAsset;

export interface LoadedMapPack {
  manifest: MapManifest;
  viewBoxString: string;
  centerX: number;
  centerY: number;
  nodes: NodeLayer;
  geometry: GeometryLayer;
  style: StyleLayer;
  allPowers: Power[];
  powerMeta: Record<Power, PowerMeta>;
  powerStyles: Record<Power, PowerStyle>;
  provinceGeometry: Record<string, ProvinceGeometry>;
  allProvinceGeometries: ProvinceGeometry[];
  layout: MapLayout;
  seaIds: Set<string>;
  impassableShapes: ImpassableShape[];
  art: {
    defs?: LoadedArtAsset;
    background?: LoadedArtAsset;
    overlay?: LoadedArtAsset;
    foreground?: LoadedArtAsset;
    light?: LoadedArtAsset;
    borders?: LoadedArtAsset;
    snowSpring?: LoadedArtAsset;
    snowFall?: LoadedArtAsset;
    snowWinter?: LoadedArtAsset;
  };
  flags: Record<Power, LoadedFlagAsset>;
  openings: Opening[];
  /** The look this pack was loaded with (`MapSkin.id`), or null for the pack's own art and style. */
  activeSkin?: string | null;
  /** The pack's own style, without the look's changes, to draw its other looks from. */
  packStyle?: StyleLayer;
}
