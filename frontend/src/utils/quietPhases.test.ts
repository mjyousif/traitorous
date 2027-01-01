import { describe, expect, it } from 'vitest';
import { defaultGameRules } from '../gameOptions/registry';
import type { GameRules } from '../types/diplomacy';
import { pressReopens } from './quietPhases';

const at = (
  season: string,
  year: number,
  phase: string,
  rules: Partial<GameRules> = {},
) =>
  pressReopens({
    season,
    year,
    phase,
    rules: { ...defaultGameRules(), press: 'quiet', ...rules },
  });

describe('pressReopens', () => {
  it('is null while orders are being written, and under any other press rule', () => {
    expect(at('Spring', 1901, 'Movement')).toBeNull();
    expect(at('Fall', 1901, 'Retreats', { press: 'full' })).toBeNull();
  });

  it('names the next order turn', () => {
    expect(at('Spring', 1901, 'Retreats')).toBe('with the Fall 1901 orders');
    expect(at('Fall', 1901, 'Retreats')).toBe('with the Spring 1902 orders');
    expect(at('Winter', 1901, 'Adjustments')).toBe(
      'with the Spring 1902 orders',
    );
  });

  it('waits for the end of the game on its last retreats', () => {
    expect(at('Fall', 1905, 'Retreats', { end_year: 1905 })).toBe(
      'when the game ends',
    );
  });
});
