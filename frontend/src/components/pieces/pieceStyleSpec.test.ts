import { describe, expect, it } from 'vitest';
import { PIECE_STYLES } from '../../utils/displayPrefs';
import { THEME_PIECES } from '../../utils/themePieces';
import { getPieceStyleSpec, PIECE_STYLE_SPECS } from './pieceStyleSpec';

describe('PIECE_STYLE_SPECS', () => {
  it('defines a spec for every piece style and every theme piece', () => {
    expect(Object.keys(PIECE_STYLE_SPECS).sort()).toEqual(
      [...PIECE_STYLES, ...THEME_PIECES].sort(),
    );
    for (const style of PIECE_STYLES) {
      expect(getPieceStyleSpec(style)).toBe(PIECE_STYLE_SPECS[style]);
    }
  });

  it('anchors nameplate on names and all other styles on unit points', () => {
    expect(
      PIECE_STYLES.filter((s) => getPieceStyleSpec(s).unitAnchor === 'name'),
    ).toEqual(['nameplate']);
    expect(
      PIECE_STYLES.filter((s) => getPieceStyleSpec(s).replacesOccupiedName),
    ).toEqual(['nameplate']);
  });

  it('uses distinct star anchors and pieceCarriesStar flags', () => {
    expect(
      PIECE_STYLES.filter((s) => getPieceStyleSpec(s).starAnchor === 'unit'),
    ).toEqual(['seated', 'flags']);
    expect(
      PIECE_STYLES.filter((s) => getPieceStyleSpec(s).starAnchor === 'star'),
    ).toEqual(['classic', 'compact', 'nameplate']);
    expect(
      PIECE_STYLES.filter((s) => getPieceStyleSpec(s).pieceCarriesStar),
    ).toEqual(['seated', 'nameplate']);
  });

  it('gives the theme pieces their own markers and the player styles the standard ones', () => {
    for (const style of PIECE_STYLES) {
      expect(getPieceStyleSpec(style).markers).toBe('standard');
    }
    expect(getPieceStyleSpec('kriegsspiel').markers).toBe('inkBrass');
    expect(getPieceStyleSpec('bubble').markers).toBe('glass');
  });
});
