import { describe, expect, it } from 'vitest';
import { PIECE_STYLES } from '../../utils/displayPrefs';
import { getPieceStyleSpec, PIECE_STYLE_SPECS } from './pieceStyleSpec';

describe('PIECE_STYLE_SPECS', () => {
  it('defines a spec for every piece style', () => {
    expect(Object.keys(PIECE_STYLE_SPECS).sort()).toEqual(
      [...PIECE_STYLES].sort(),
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
});
