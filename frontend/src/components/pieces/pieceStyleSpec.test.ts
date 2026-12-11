import { describe, expect, it } from 'vitest';
import { PIECE_STYLES } from '../../utils/displayPrefs';
import { THEME_PIECES } from '../../utils/themePieces';
import {
  getPieceStyleSpec,
  PIECE_BASE_SIZE,
  PIECE_STYLE_SPECS,
} from './pieceStyleSpec';

describe('PIECE_STYLE_SPECS', () => {
  it('defines a spec for every piece style and every theme piece', () => {
    expect(Object.keys(PIECE_STYLE_SPECS).sort()).toEqual(
      [...PIECE_STYLES, ...THEME_PIECES].sort(),
    );
    for (const style of PIECE_STYLES) {
      expect(getPieceStyleSpec(style)).toBe(PIECE_STYLE_SPECS[style]);
    }
  });

  it('shares one baseSize across every player style and theme piece', () => {
    for (const style of [...PIECE_STYLES, ...THEME_PIECES]) {
      expect(getPieceStyleSpec(style).baseSize).toBe(PIECE_BASE_SIZE);
    }
  });

  it('uses distinct star anchors and pieceCarriesStar flags', () => {
    expect(
      PIECE_STYLES.filter((s) => getPieceStyleSpec(s).starAnchor === 'unit'),
    ).toEqual(['seated']);
    expect(
      PIECE_STYLES.filter((s) => getPieceStyleSpec(s).starAnchor === 'star'),
    ).toEqual(['compact']);
    expect(
      PIECE_STYLES.filter((s) => getPieceStyleSpec(s).pieceCarriesStar),
    ).toEqual(['seated']);
  });

  it('gives the theme pieces their own bodies and markers and the player styles discs', () => {
    for (const style of PIECE_STYLES) {
      expect(getPieceStyleSpec(style).body).toBe('disc');
      expect(getPieceStyleSpec(style).markers).toBe('standard');
    }
    expect(getPieceStyleSpec('kriegsspiel').body).toBe('block');
    expect(getPieceStyleSpec('kriegsspiel').markers).toBe('inkBrass');
    expect(getPieceStyleSpec('bubble').body).toBe('bubble');
    expect(getPieceStyleSpec('bubble').markers).toBe('glass');
  });
});
