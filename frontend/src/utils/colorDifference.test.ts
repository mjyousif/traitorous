import { describe, expect, it } from 'vitest';
import { deltaE2000, hexDeltaE, hexToLab } from './colorDifference';

describe('deltaE2000', () => {
  // Reference pairs from Sharma, Wu & Dalal (2005), "The CIEDE2000 Color-Difference Formula".
  it.each([
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ])('matches the published value for %j vs %j', (a, b, expected) => {
    const [L1, a1, b1] = a;
    const [L2, a2, b2] = b;
    expect(
      deltaE2000({ L: L1, a: a1, b: b1 }, { L: L2, a: a2, b: b2 }),
    ).toBeCloseTo(expected, 3);
  });

  it('is symmetric and zero for the same colour', () => {
    expect(hexDeltaE('#1b3f8a', '#1b3f8a')).toBe(0);
    expect(hexDeltaE('#1b3f8a', '#36312b')).toBeCloseTo(
      hexDeltaE('#36312b', '#1b3f8a'),
      9,
    );
  });
});

describe('hexToLab', () => {
  it('puts white at L 100 and black at L 0, both neutral', () => {
    const white = hexToLab('#fff');
    const black = hexToLab('#000000');
    expect(white.L).toBeCloseTo(100, 2);
    expect(Math.abs(white.a) + Math.abs(white.b)).toBeLessThan(0.01);
    expect(black.L).toBeCloseTo(0, 5);
  });

  it('rejects a colour that is not hex', () => {
    expect(() => hexToLab('rgb(0,0,0)')).toThrow();
  });
});
