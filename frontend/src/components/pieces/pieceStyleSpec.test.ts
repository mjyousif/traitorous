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

  it('uses distinct star placement modes for seated and flags while keeping compact and nameplate separate', () => {
    expect(
      PIECE_STYLES.filter(
        (s) => getPieceStyleSpec(s).starMode === 'carried-on-unit',
      ),
    ).toEqual(['seated']);
    expect(
      PIECE_STYLES.filter((s) => getPieceStyleSpec(s).starMode === 'on-unit'),
    ).toEqual(['flags']);
    expect(
      PIECE_STYLES.filter((s) => getPieceStyleSpec(s).starMode === 'separate'),
    ).toEqual(['classic', 'compact', 'nameplate']);
  });
});
