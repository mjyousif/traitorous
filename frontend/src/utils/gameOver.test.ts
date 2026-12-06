import { describe, expect, it } from 'vitest';
import { drawPowersOf, isGameOver, sharesResult } from './gameOver';

describe('gameOver helpers', () => {
  it('treats a solo win and an agreed draw as the end of the game', () => {
    expect(isGameOver(null)).toBe(false);
    expect(isGameOver({ winner: null, draw_powers: [] })).toBe(false);
    expect(isGameOver({ winner: 'FRANCE' })).toBe(true);
    expect(isGameOver({ draw_powers: ['FRANCE', 'ENGLAND'] })).toBe(true);
  });

  it('names the powers sharing a draw and who shares the result', () => {
    const drawn = { winner: null, draw_powers: ['FRANCE', 'ENGLAND'] };
    expect(drawPowersOf(drawn)).toEqual(['FRANCE', 'ENGLAND']);
    expect(drawPowersOf({ winner: 'FRANCE' })).toEqual([]);
    expect(sharesResult(drawn, 'ENGLAND')).toBe(true);
    expect(sharesResult(drawn, 'TURKEY')).toBe(false);
    expect(sharesResult({ winner: 'TURKEY' }, 'TURKEY')).toBe(true);
  });
});
