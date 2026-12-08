import { describe, expect, it } from 'vitest';
import { isSetupTurn } from './setupTurn';

describe('isSetupTurn', () => {
  it('is the adjustments before the first year only', () => {
    const at = (season: string, year: number, phase: string) =>
      isSetupTurn({ season, year, phase }, 1901);
    expect(at('Winter', 1900, 'Adjustments')).toBe(true);
    expect(at('Winter', 1901, 'Adjustments')).toBe(false);
    expect(at('Spring', 1901, 'Movement')).toBe(false);
  });
});
