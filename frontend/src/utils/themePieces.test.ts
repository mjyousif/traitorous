import { describe, expect, it } from 'vitest';
import { boardPieces, isThemePiece, themePieceFor } from './themePieces';

describe('boardPieces', () => {
  const picks = { pieceStyle: 'flags', unitMark: 'nato' } as const;

  it("uses the player's own style and marks in the Default theme", () => {
    expect(boardPieces({ theme: 'default', ...picks })).toEqual(picks);
  });

  it('draws the theme pieces in 1901 and Aero, whatever the player picked', () => {
    expect(boardPieces({ theme: '1901', ...picks })).toEqual({
      pieceStyle: 'kriegsspiel',
      unitMark: 'kriegsspiel',
    });
    expect(boardPieces({ theme: 'aero', ...picks })).toEqual({
      pieceStyle: 'bubble',
      unitMark: 'bubble',
    });
  });

  it('knows which values are theme pieces', () => {
    expect(themePieceFor('default')).toBeNull();
    expect(isThemePiece('bubble')).toBe(true);
    expect(isThemePiece('classic')).toBe(false);
  });
});
