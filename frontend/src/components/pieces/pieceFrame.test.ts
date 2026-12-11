import { describe, expect, it } from 'vitest';
import { PIECE_STYLES } from '../../utils/displayPrefs';
import {
  getPieceArrowScale,
  getPieceFrame,
  pieceCarriesStar,
} from './pieceFrame';
import { PIECE_BASE_SIZE } from './pieceStyleSpec';

describe('getPieceFrame', () => {
  it('derives the shared frame from baseSize for disc styles', () => {
    expect(getPieceFrame('compact')).toEqual({
      center: { x: 0, y: 0 },
      ringScale: PIECE_BASE_SIZE * 1.05,
      block: null,
      hitRadius: 11,
      badgeLeft: { x: -11, y: -11 },
      badgeRight: { x: 10.5, y: -10.5 },
      bannerY: 17,
      dislodgeOffset: { x: 14.3, y: -11.7 },
      steppedAsideBannerY: -17,
    });
    expect(getPieceFrame('seated')).toEqual(getPieceFrame('compact'));
  });

  it('sets block scale on Kriegsspiel pieces and null on bubbles', () => {
    expect(getPieceFrame('kriegsspiel').block).toBe(PIECE_BASE_SIZE);
    expect(getPieceFrame('bubble').block).toBeNull();
  });
});

describe('getPieceArrowScale', () => {
  it('returns the shared baseSize across all styles', () => {
    for (const style of PIECE_STYLES) {
      expect(getPieceArrowScale(style)).toBe(PIECE_BASE_SIZE);
    }
    expect(getPieceArrowScale('kriegsspiel')).toBe(PIECE_BASE_SIZE);
    expect(getPieceArrowScale('bubble')).toBe(PIECE_BASE_SIZE);
  });
});

describe('pieceCarriesStar', () => {
  it('puts a supply centre star on the piece only in Star seat', () => {
    expect(
      PIECE_STYLES.filter((style) => pieceCarriesStar(style, true)),
    ).toEqual(['seated']);
    expect(
      PIECE_STYLES.filter((style) => pieceCarriesStar(style, false)),
    ).toEqual([]);
  });
});
