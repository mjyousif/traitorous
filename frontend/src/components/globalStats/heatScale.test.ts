import { describe, expect, it } from 'vitest';
import { formatRate, heatCells, heatFill, maxRate } from './heatScale';

const HEAT = [
  { province: 'BUR', bounces: 20, captures: 2, dislodgements: 1, games: 10 },
  { province: 'KIE', bounces: 3, captures: 6, dislodgements: 0, games: 3 },
  { province: 'NTH', bounces: 0, captures: 0, dislodgements: 4, games: 4 },
];

describe('heatCells', () => {
  it('divides by every finished game on the map, not the games the province saw', () => {
    const cells = heatCells(HEAT, 'bounces', 40);
    expect(cells.BUR.rate).toBe(0.5);
    // KIE only had action in 3 games: its own count would make it a 1-per-game province.
    expect(cells.KIE.rate).toBe(3 / 40);
    expect(cells.KIE.games).toBe(3);
  });

  it('places the busiest province at the top of the scale and nothing at the bottom', () => {
    const cells = heatCells(HEAT, 'captures', 40);
    expect(cells.KIE.t).toBe(1);
    expect(cells.BUR.t).toBeCloseTo(1 / 3);
    expect(cells.NTH.t).toBe(0);
    expect(maxRate(cells)).toBe(6 / 40);
  });

  it('switches measure', () => {
    const cells = heatCells(HEAT, 'dislodgements', 40);
    expect(cells.NTH.t).toBe(1);
    expect(cells.KIE.count).toBe(0);
  });

  it('gives no cell to a province not on the list', () => {
    expect(heatCells(HEAT, 'bounces', 40).MUN).toBeUndefined();
  });

  it('copes with no games and with a measure nobody has seen', () => {
    expect(heatCells(HEAT, 'bounces', 0)).toEqual({});
    const none = heatCells(
      [
        {
          province: 'BUR',
          bounces: 0,
          captures: 0,
          dislodgements: 0,
          games: 3,
        },
      ],
      'bounces',
      3,
    );
    expect(none.BUR.t).toBe(0);
    expect(maxRate(none)).toBe(0);
  });
});

describe('heatFill', () => {
  it('mixes the theme ramp, clamped to its ends', () => {
    expect(heatFill(0)).toBe(
      'color-mix(in oklab, var(--heat-high) 0%, var(--heat-low))',
    );
    expect(heatFill(0.426)).toContain('var(--heat-high) 43%');
    expect(heatFill(2)).toContain('100%');
    expect(heatFill(-1)).toContain(' 0%');
  });
});

describe('formatRate', () => {
  it('keeps small rates readable', () => {
    expect(formatRate(0.5)).toBe('0.50 per game');
    expect(formatRate(0.075)).toBe('0.075 per game');
    expect(formatRate(0)).toBe('0.00 per game');
  });
});
