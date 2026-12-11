import { describe, expect, it } from 'vitest';
import { boardPieces, isThemePiece, themePieceFor } from './themePieces';

describe('boardPieces', () => {
  const picks = {
    pieceStyle: 'compact',
    unitMark: 'vehicles',
    themeUnitMark: 'theme',
  } as const;

  it("uses the player's own style and marks in the Default theme", () => {
    expect(
      boardPieces({ theme: 'default', ...picks, themeUnitMark: 'letters' }),
    ).toEqual({ pieceStyle: 'compact', unitMark: 'vehicles' });
  });

  it('draws the theme pieces in 1901 and Aero, with their own marks by default', () => {
    expect(boardPieces({ theme: '1901', ...picks })).toEqual({
      pieceStyle: 'kriegsspiel',
      unitMark: 'kriegsspiel',
    });
    expect(boardPieces({ theme: 'aero', ...picks })).toEqual({
      pieceStyle: 'bubble',
      unitMark: 'bubble',
    });
  });

  it("draws the marks the player picked for a theme's pieces on them", () => {
    expect(
      boardPieces({ theme: '1901', ...picks, themeUnitMark: 'letters' }),
    ).toEqual({ pieceStyle: 'kriegsspiel', unitMark: 'letters' });
    expect(
      boardPieces({ theme: 'aero', ...picks, themeUnitMark: 'icons' }),
    ).toEqual({ pieceStyle: 'bubble', unitMark: 'icons' });
  });

  it('knows which values are theme pieces', () => {
    expect(themePieceFor('default')).toBeNull();
    expect(isThemePiece('bubble')).toBe(true);
    expect(isThemePiece('compact')).toBe(false);
  });
});
