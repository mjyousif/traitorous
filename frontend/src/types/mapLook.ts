/** How a map look is drawn (`StyleLayer.theme` and `.typography`), as `domain/map_look.py`. */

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
  /** How this look tones each country's one colour; absent draws its land in the colour itself. */
  countryTones?: CountryTones | null;
  /** Paints the land as one picture; absent tints the background art through the provinces. */
  landPaint?: LandPaintDef | null;
  /** Inks for the `borders` art; a look with that art sets them. */
  landBorders?: LandBordersDef | null;
  /** Where the selected unit can go; absent keeps the standard green and blue. */
  highlights?: HighlightsDef | null;
  /** Supply centres as pins; absent keeps the standard stars. */
  supplyPin?: SupplyPinDef | null;
}

/**
 * Where a tone takes a colour. The hue never changes, so a country is the same colour on every
 * look, only lighter or darker and more or less colourful.
 */
export interface Tone {
  /** How light it ends up (0 black, 1 white), plus `keep` times how light it was. */
  lightness: number;
  keep: number;
  /** How colourful it ends up, as a multiple of how colourful it was. */
  chroma: number;
}

/** What a look draws in each country's colour (`utils/countryTones.ts`). */
export interface CountryTones {
  /** Its land; absent uses the colour itself. */
  land?: Tone | null;
  /** Its land along the border (`landPaint`, `territoryWash`); absent uses the land's. */
  edge?: Tone | null;
  /** Its move arrows; absent uses the colour itself. */
  arrow?: Tone | null;
}

/** What is drawn in a country's colour, all worked out from it (`utils/countryTones.ts`). */
export interface CountryColors {
  /** The one colour the map gives it: its pieces, and its mark beside its name. */
  color: string;
  /** Its land. */
  fillColor: string;
  /** Its land along the border, where a look deepens it. */
  edgeColor: string;
  /** Its move arrows. */
  arrowColor: string;
  /** Lines and accents on the app's dark panels, the same whatever the map looks like. */
  uiColor: string;
}

/**
 * The land as one painted picture, redrawn only when it changes hands: each country's `land` tone
 * turns to its `edge` tone along the edge of its land, then the `light` art shades it.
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
  /** Snow, laid where the look's `snow*` art for the season says; absent leaves it out. */
  snowInk?: string | null;
  snowOpacity?: number;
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
  /** How wide the halo's stroke is, in map units; absent keeps the standard one. */
  haloWidth?: number | null;
  /** Multiplies each name's own size, for a font that runs larger or smaller than the app's. */
  sizeScale?: number | null;
  /** Letter spacing for names whose placement sets none. */
  letterSpacing?: number | null;
  /** Supply centres, set apart from their neighbours; absent draws them like the rest. */
  supplyCenter?: SupplyNameStyle | null;
  /** Sets each name along its placement's `bend`, spread by its `bendSpacing`. */
  curved?: boolean;
}
