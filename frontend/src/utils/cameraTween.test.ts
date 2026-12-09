import { describe, expect, it } from 'vitest';
import { easeOutCubic, tweenCamera } from './cameraTween';
import type { CameraState } from './mapCameraHelpers';

/** Where a board point lands on screen under a camera (`translate(x, y) scale(zoom)`). */
const onScreen = (c: CameraState, p: { x: number; y: number }) => ({
  x: c.x + c.zoom * p.x,
  y: c.y + c.zoom * p.y,
});

describe('tweenCamera', () => {
  const from: CameraState = { x: 0, y: 0, zoom: 1 };
  const to: CameraState = { x: -400, y: -300, zoom: 2 };

  it('starts at the first camera and ends exactly at the second', () => {
    expect(tweenCamera(from, to, 0)).toBe(from);
    expect(tweenCamera(from, to, 1)).toBe(to);
  });

  it('holds the zoom point still on screen all the way', () => {
    // The board point both cameras draw at the same place: (400, 300) -> (400, 300).
    const fixed = { x: 400, y: 300 };
    expect(onScreen(from, fixed)).toEqual(onScreen(to, fixed));
    for (const t of [0.1, 0.25, 0.5, 0.9]) {
      const mid = onScreen(tweenCamera(from, to, t), fixed);
      expect(mid.x).toBeCloseTo(400);
      expect(mid.y).toBeCloseTo(300);
    }
  });

  it('changes the zoom by an even factor, not an even step', () => {
    expect(tweenCamera(from, { ...to, zoom: 4 }, 0.5).zoom).toBeCloseTo(2);
  });

  it('pans in a straight line when the zoom does not change', () => {
    expect(tweenCamera(from, { x: 100, y: -50, zoom: 1 }, 0.5)).toEqual({
      x: 50,
      y: -25,
      zoom: 1,
    });
  });
});

describe('easeOutCubic', () => {
  it('runs from 0 to 1, fastest at the start', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.25)).toBeGreaterThan(0.5);
    expect(easeOutCubic(-1)).toBe(0);
    expect(easeOutCubic(2)).toBe(1);
  });
});
