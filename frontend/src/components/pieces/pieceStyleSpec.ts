import type { BoardPieceStyle } from '../../utils/themePieces';

export type UnitAnchorMode = 'unit' | 'name';
export type StarAnchorMode = 'star' | 'unit';
/**
 * How the map marks a piece's state and orders: the standard rings and badges, the 1901
 * theme's ink and brass, or Frutiger Aero's glass and glow.
 */
export type PieceMarkers = 'standard' | 'inkBrass' | 'glass';

/**
 * Declarative description of how a piece style binds onto the shared canonical map layout.
 * Layout coordinates live in the active Map Pack's Style Layer (`style.json`); styles vary only in where they anchor
 * units and stars, whether an occupied piece carries its star, and how pieces render.
 */
export interface PieceStyleSpec {
  /** Where the unit sits inside a province (`unit` slot vs. `name` slot; split coasts always use their coast point). */
  unitAnchor: UnitAnchorMode;
  /** Where a separate star sits on the map (`star` slot vs. `unit` base). */
  starAnchor: StarAnchorMode;
  /** Whether an occupied piece carries the province's supply-center star itself (`seated`, `nameplate`). */
  pieceCarriesStar: boolean;
  /** Scale passed to `<SupplyStar>` when drawn on the map. */
  starScale: number;
  /** Body scale for disc-based styles (`classic`, `seated`, `compact`) and the themes' blocks and bubbles. */
  discScale?: number;
  /** How far order arrows stop short of a piece, relative to the classic token. */
  arrowScale: number;
  /** Whether an occupied province's rendered unit replaces its map name label (`nameplate`). */
  replacesOccupiedName: boolean;
  /** The rings, badges, banners and arrows drawn around the piece. */
  markers: PieceMarkers;
}

export const PIECE_STYLE_SPECS: Record<BoardPieceStyle, PieceStyleSpec> = {
  classic: {
    unitAnchor: 'unit',
    starAnchor: 'star',
    pieceCarriesStar: false,
    starScale: 1,
    discScale: 1,
    arrowScale: 1,
    replacesOccupiedName: false,
    markers: 'standard',
  },
  seated: {
    unitAnchor: 'unit',
    starAnchor: 'unit',
    pieceCarriesStar: true,
    starScale: 0.85,
    discScale: 0.76,
    arrowScale: 0.8,
    replacesOccupiedName: false,
    markers: 'standard',
  },
  compact: {
    unitAnchor: 'unit',
    starAnchor: 'star',
    pieceCarriesStar: false,
    starScale: 0.65,
    discScale: 0.65,
    arrowScale: 0.7,
    replacesOccupiedName: false,
    markers: 'standard',
  },
  flags: {
    unitAnchor: 'unit',
    starAnchor: 'unit',
    pieceCarriesStar: false,
    starScale: 0.72,
    arrowScale: 0.7,
    replacesOccupiedName: false,
    markers: 'standard',
  },
  nameplate: {
    unitAnchor: 'name',
    starAnchor: 'star',
    pieceCarriesStar: true,
    starScale: 0.65,
    arrowScale: 0.8,
    replacesOccupiedName: true,
    markers: 'standard',
  },
  // The themes' own pieces (`utils/themePieces.ts`). Arrows start just off the piece's edge.
  kriegsspiel: {
    unitAnchor: 'unit',
    starAnchor: 'star',
    pieceCarriesStar: false,
    starScale: 0.8,
    discScale: 0.78,
    arrowScale: 0.93,
    replacesOccupiedName: false,
    markers: 'inkBrass',
  },
  bubble: {
    unitAnchor: 'unit',
    starAnchor: 'star',
    pieceCarriesStar: false,
    starScale: 0.8,
    discScale: 0.8,
    arrowScale: 1.05,
    replacesOccupiedName: false,
    markers: 'glass',
  },
};

export function getPieceStyleSpec(style: BoardPieceStyle): PieceStyleSpec {
  return PIECE_STYLE_SPECS[style];
}
