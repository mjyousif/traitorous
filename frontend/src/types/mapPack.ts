import type { Power, PowerMeta, ProvinceType } from './diplomacy';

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
  /** Interface themes (`DisplayPrefs.theme`) that draw the map in this look. The first look that
   * names a theme is that theme's own; the player can pick another (`DisplayPrefs.mapLook`). */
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

export interface MapTheme {
  parchment: string;
  neutralFill: string;
  neutralHoverFill: string;
  seaFill: string;
  voidFill?: string;
  /** The open sea's colour in the look's background art, for drawings made without that art
   * (the lobby's mini-maps). */
  seaBackdrop?: string;
  defaultFillOpacity: number;
  defaultHoverOpacity: number;
  defaultShiftOpacity: number;
  renderNativeBorders?: boolean;
  borderColor?: string;
  borderWidth?: number;
  seaBorderColor?: string;
  seaBorderWidth?: number;
  seaBorderDasharray?: string;
  impassableStripeColor?: string;
  impassableStripeOpacity?: number;
  /**
   * The flat stone a thumbnail (the lobby's mini map) paints land nobody can enter, where the
   * board shows the look's art. Absent keeps the pale stone that suits Classic.
   */
  impassableFill?: string;
  /** How order arrows are drawn; absent keeps the standard arrows. */
  arrows?: ArrowStyleDef | null;
  /** Colour washed inward from each power's frontier; absent keeps the plain tint. */
  territoryWash?: TerritoryWashDef | null;
  /** Paints the land as one picture; absent tints the background art through the provinces. */
  landPaint?: LandPaintDef | null;
  /** Inks for the `borders` art; a look with that art sets them. */
  landBorders?: LandBordersDef | null;
  /** Where the selected unit can go; absent keeps the standard green and blue. */
  highlights?: HighlightsDef | null;
  /** Supply centres as pins; absent keeps the standard stars. */
  supplyPin?: SupplyPinDef | null;
  /** A dark line around the 1901 theme's blocks, for a look whose sea or land is as light as
   * they are; absent leaves them their ivory edge alone. */
  pieceEdge?: string | null;
}

/**
 * The land as one painted picture, redrawn only when it changes hands: each power's `fillColor`
 * deepens to its `washColor` along the edge of its land, then the `light` art shades it.
 */
export interface LandPaintDef {
  /** How far the colour at the edge reaches in, in map units. */
  washWidth?: number;
  washOpacity?: number;
  /** Ink of each country's name, laid across its land; absent leaves the names out. */
  nameInk?: string | null;
  nameOpacity?: number;
  /** The shadow of the groove two powers' border is laid in; absent leaves it out. */
  grooveInk?: string | null;
  grooveOpacity?: number;
}

export interface BorderInk {
  color: string;
  width: number;
}

export interface LandBordersDef {
  /** Between two provinces of one power. */
  inside: BorderInk;
  /** Where either side is land nobody holds. */
  unowned: BorderInk;
  /** Between two powers: strokes laid over each other, widest first. */
  front: BorderInk[];
}

/** A province lit as somewhere the selected unit can go: its tint and its outline. */
export interface HighlightInk {
  color: string;
  opacity: number;
  /** Under the pointer; absent keeps the same colour. */
  hoverColor?: string | null;
  hoverOpacity: number;
  line: string;
  lineWidth?: number;
}

/** Where the selected unit can go, and a sea under the pointer. Absent keeps the standard ink. */
export interface HighlightsDef {
  /** Land the unit can move to by itself. */
  move?: HighlightInk | null;
  /** Sea the unit can move to by itself. */
  moveSea?: HighlightInk | null;
  /** Land it can reach by convoy. */
  convoy?: HighlightInk | null;
  /** Land that needs another power's fleet: a dashed outline only. */
  farConvoy?: BorderInk | null;
  /** A sea under the pointer with no unit selected. */
  seaHover?: string | null;
  seaHoverOpacity?: number;
}

/** Supply centres as enamelled pins, in the owner's piece colour. */
export interface SupplyPinDef {
  rim: string;
  /** The rim's shaded edge. */
  rimShade: string;
  /** The face and star of a centre nobody holds. */
  emptyFace: string;
  emptyStar: string;
  /** The star of a centre somebody holds. */
  star: string;
}

/** An old atlas's hand-tinted borders: a power's colour, strongest along its frontier. */
export interface TerritoryWashDef {
  /** How far the colour reaches in, in map units. */
  width: number;
  opacity: number;
}

/** A look's order arrows. Gameplay colours (errors, warnings, outcomes) never change. */
export interface ArrowStyleDef {
  widthScale?: number;
  /** Largest sideways shift of a hand-drawn line, in map units (baked into the path). */
  wobble?: number;
  halo?: boolean;
  opacity?: number;
  supportDasharray?: string | null;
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

/** How the names of supply centres differ from the other names of their type. */
export interface SupplyNameStyle {
  fontWeight?: number | null;
  uppercase?: boolean | null;
  sizeScale?: number | null;
  letterSpacing?: number | null;
}

export interface NameTypography {
  fontStyle: 'normal' | 'italic';
  fontWeight: number;
  uppercase: boolean;
  halo: boolean;
  /** One size for every abbreviation of this type, whatever size its full name has. */
  abbreviationSize?: number;
  /** The letter spacing that goes with `abbreviationSize`. */
  abbreviationSpacing?: number;
  /** CSS font-family list for these names; absent keeps the app's map font. */
  fontFamily?: string | null;
  /** The names' ink; absent keeps black. A dark look sets a light one. */
  color?: string | null;
  /** The halo behind names that have one; absent keeps the paper-coloured halo. */
  haloColor?: string | null;
  /** Multiplies each name's own size, for a font that runs larger or smaller than the app's. */
  sizeScale?: number | null;
  /** Letter spacing for names whose placement sets none. */
  letterSpacing?: number | null;
  /** Supply centres, set apart from their neighbours; absent draws them like the rest. */
  supplyCenter?: SupplyNameStyle | null;
  /** Sets each name along its placement's `bend`, spread by its `bendSpacing`. */
  curved?: boolean;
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
  | { kind: 'image'; url: string; alignment?: ArtLayerAlignment };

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
  };
  flags: Record<Power, LoadedFlagAsset>;
  openings: Opening[];
  /** The look this pack was loaded with (`MapSkin.id`), or null for the pack's own art and style. */
  activeSkin?: string | null;
}
