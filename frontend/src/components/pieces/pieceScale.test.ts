import { describe, expect, it } from 'vitest';
import { computeDampedZoomScale } from './pieceScale';

describe('computeDampedZoomScale', () => {
  it('stays constant on the map when zoomed out or at 1x', () => {
    expect(computeDampedZoomScale(0.5)).toBe(1);
    expect(computeDampedZoomScale(0.75)).toBe(1);
    expect(computeDampedZoomScale(1)).toBe(1);
  });

  it('dampens growth sub-linearly when zoomed in', () => {
    const at2x = computeDampedZoomScale(2);
    expect(at2x).toBeGreaterThan(0.5);
    expect(at2x).toBeLessThan(1);
    expect(at2x).toBeCloseTo(2 ** -0.35);
    expect(computeDampedZoomScale(4)).toBeLessThan(at2x);
    expect(computeDampedZoomScale(4)).toBeCloseTo(4 ** -0.35);
  });

  it('falls back to 1 for non-positive or non-finite zoom', () => {
    expect(computeDampedZoomScale(0)).toBe(1);
    expect(computeDampedZoomScale(-2)).toBe(1);
    expect(computeDampedZoomScale(Number.NaN)).toBe(1);
    expect(computeDampedZoomScale(Number.POSITIVE_INFINITY)).toBe(1);
  });
});
