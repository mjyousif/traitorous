/**
 * Some themes bring pieces of their own, which replace the player's piece style while the
 * theme is on: 1901 sets Kriegsspiel blocks, Frutiger Aero glass bubbles. They carry the
 * theme's own army and fleet marks unless the player picks other marks for them
 * (`themeUnitMark`). The Default theme has none, so the player's own choices apply.
 *
 * Like every display preference this changes only what one player sees.
 */
import type {
  PieceStyle,
  Theme,
  ThemeUnitMark,
  UnitMark,
} from './displayPrefs';

export const THEME_PIECES = ['kriegsspiel', 'bubble'] as const;
export type ThemePiece = (typeof THEME_PIECES)[number];

/** The piece style the map draws: one the player picks, or a theme's own. */
export type BoardPieceStyle = PieceStyle | ThemePiece;
/** The army and fleet marks the map draws: one the player picks, or a theme's own. */
export type BoardUnitMark = UnitMark | ThemePiece;

const PIECES_BY_THEME: Record<Theme, ThemePiece | null> = {
  default: null,
  aero: 'bubble',
  '1901': 'kriegsspiel',
};

/** The pieces a theme brings, or null if the player's own style and marks apply. */
export function themePieceFor(theme: Theme): ThemePiece | null {
  return PIECES_BY_THEME[theme];
}

export function isThemePiece(value: string): value is ThemePiece {
  return (THEME_PIECES as readonly string[]).includes(value);
}

/**
 * The piece style and marks the board draws for these preferences: the theme's pieces, if it
 * has any, with its own marks or the ones the player picked for them.
 */
export function boardPieces(prefs: {
  theme: Theme;
  pieceStyle: PieceStyle;
  unitMark: UnitMark;
  themeUnitMark: ThemeUnitMark;
}): { pieceStyle: BoardPieceStyle; unitMark: BoardUnitMark } {
  const piece = themePieceFor(prefs.theme);
  if (!piece) return { pieceStyle: prefs.pieceStyle, unitMark: prefs.unitMark };
  const mark = prefs.themeUnitMark;
  return { pieceStyle: piece, unitMark: mark === 'theme' ? piece : mark };
}
