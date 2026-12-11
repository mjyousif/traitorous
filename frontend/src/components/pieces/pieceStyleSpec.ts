import type { BoardPieceStyle } from '../../utils/themePieces';

export type PieceBody = 'disc' | 'block' | 'bubble';
export type StarAnchorMode = 'star' | 'unit';
/**
 * How the map marks a piece's state and orders: the standard rings and badges, the 1901
 * theme's ink and brass, or Frutiger Aero's glass and glow.
 */
export type PieceMarkers = 'standard' | 'inkBrass' | 'glass';

/**
 * Shared base size (as a fraction of the original classic token) for all piece styles, theme
 * pieces, supply-center stars, and arrow stand-offs. The player's Unit size slider scales on top.
 */
export const PIECE_BASE_SIZE = 0.65;

/**
 * Declarative description of how a piece style renders and anchors on the shared canonical map layout.
 * Layout coordinates live in the active Map Pack's Style Layer (`style.json`).
 */
export interface PieceStyleSpec {
  /** The piece shape rendered by `<MapPiece>`. */
  body: PieceBody;
  /** Where a separate star sits on the map (`star` slot vs. `unit` base). */
  starAnchor: StarAnchorMode;
  /** Whether an occupied piece carries the province's supply-center star itself (`seated`). */
  pieceCarriesStar: boolean;
  /** Shared base scale for tokens, stars, and arrow stand-offs before the Unit size slider. */
  baseSize: number;
  /** The rings, badges, banners and arrows drawn around the piece. */
  markers: PieceMarkers;
}

export const PIECE_STYLE_SPECS: Record<BoardPieceStyle, PieceStyleSpec> = {
  compact: {
    body: 'disc',
    starAnchor: 'star',
    pieceCarriesStar: false,
    baseSize: PIECE_BASE_SIZE,
    markers: 'standard',
  },
  seated: {
    body: 'disc',
    starAnchor: 'unit',
    pieceCarriesStar: true,
    baseSize: PIECE_BASE_SIZE,
    markers: 'standard',
  },
  // The themes' own pieces (`utils/themePieces.ts`).
  kriegsspiel: {
    body: 'block',
    starAnchor: 'star',
    pieceCarriesStar: false,
    baseSize: PIECE_BASE_SIZE,
    markers: 'inkBrass',
  },
  bubble: {
    body: 'bubble',
    starAnchor: 'star',
    pieceCarriesStar: false,
    baseSize: PIECE_BASE_SIZE,
    markers: 'glass',
  },
};

export function getPieceStyleSpec(style: BoardPieceStyle): PieceStyleSpec {
  return PIECE_STYLE_SPECS[style];
}
