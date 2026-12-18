import { describe, expect, it } from 'vitest';
import { computeUnitZoomScale } from './pieceScale';

describe('computeUnitZoomScale', () => {
  it('keeps pieces constant on the map in map mode', () => {
    expect(computeUnitZoomScale(0.75, 'map')).toBe(1);
    expect(computeUnitZoomScale(1, 'map')).toBe(1);
    expect(computeUnitZoomScale(3, 'map')).toBe(1);
  });

  it('keeps pieces constant on screen in screen mode', () => {
    expect(computeUnitZoomScale(0.75, 'screen')).toBeCloseTo(1 / 0.75);
    expect(computeUnitZoomScale(1, 'screen')).toBe(1);
    expect(computeUnitZoomScale(2, 'screen')).toBe(0.5);
    expect(computeUnitZoomScale(4, 'screen')).toBe(0.25);
  });

  it('stays constant on map when zoomed out and dampens growth when zoomed in', () => {
    expect(computeUnitZoomScale(0.75, 'damped')).toBe(1);
    expect(computeUnitZoomScale(1, 'damped')).toBe(1);
    const at2x = computeUnitZoomScale(2, 'damped');
    expect(at2x).toBeGreaterThan(0.5);
    expect(at2x).toBeLessThan(1);
    expect(computeUnitZoomScale(4, 'damped')).toBeLessThan(at2x);
  });
});
