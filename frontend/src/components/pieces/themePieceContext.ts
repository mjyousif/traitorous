import { createContext, useContext } from 'react';
import {
  type BoardPieceStyle,
  type BoardUnitMark,
  isThemePiece,
  type ThemePiece,
} from '../../utils/themePieces';

/**
 * The pieces the player's theme brings (`themePieceFor`), or null in the Default theme. The
 * game screen provides it, so unit icons off the map (sidebars, history) draw the same piece
 * as the board even when the player has put their own marks on a theme's pieces.
 */
export const ThemePieceContext = createContext<ThemePiece | null>(null);

/**
 * The piece a unit icon draws these marks on: a theme's own marks come on its piece; any other
 * marks sit on the theme's piece while one is on, and on a standard disc token otherwise.
 */
export function useUnitIconStyle(mark: BoardUnitMark): BoardPieceStyle {
  const themePiece = useContext(ThemePieceContext);
  return isThemePiece(mark) ? mark : (themePiece ?? 'compact');
}
