import { describe, expect, it } from 'vitest';
import {
  classifyWheel,
  looksLikeTrackpad,
  normaliseWheelDelta,
} from './wheelIntent';

const ev = (over: Partial<WheelEvent> = {}) => ({
  deltaX: 0,
  deltaY: 0,
  deltaMode: 0,
  ctrlKey: false,
  ...over,
});

describe('classifyWheel', () => {
  it('zooms on a mouse wheel notch', () => {
    const intent = classifyWheel(ev({ deltaY: 100 }), 'auto');
    expect(intent.kind).toBe('zoom');
    if (intent.kind === 'zoom')
      expect(intent.factor).toBeCloseTo(Math.exp(-0.14));
  });

  it('pans on a trackpad scroll: sideways movement or small fractional steps', () => {
    expect(classifyWheel(ev({ deltaX: 4, deltaY: 30 }), 'auto')).toEqual({
      kind: 'pan',
      dx: 4,
      dy: 30,
    });
    expect(classifyWheel(ev({ deltaY: 2.5 }), 'auto').kind).toBe('pan');
    expect(classifyWheel(ev({ deltaY: 12 }), 'auto').kind).toBe('pan');
  });

  it('zooms on a pinch, with steps small enough to feel the fingers but never dropped', () => {
    const intent = classifyWheel(ev({ deltaY: 2, ctrlKey: true }), 'pan');
    expect(intent.kind).toBe('zoom');
    if (intent.kind === 'zoom') {
      expect(intent.factor).toBeLessThan(1);
      expect(intent.factor).toBeCloseTo(Math.exp(-0.02));
    }
    // A huge burst is capped, so one event cannot jump the camera.
    const burst = classifyWheel(ev({ deltaY: -400, ctrlKey: true }), 'auto');
    if (burst.kind === 'zoom') expect(burst.factor).toBe(1.5);
  });

  it('lets the player pin the behaviour', () => {
    expect(classifyWheel(ev({ deltaY: 100 }), 'pan').kind).toBe('pan');
    expect(classifyWheel(ev({ deltaX: 4, deltaY: 3 }), 'zoom').kind).toBe(
      'zoom',
    );
  });

  it('counts lines and pages in pixels, and treats them as a mouse', () => {
    expect(normaliseWheelDelta(ev({ deltaY: 3, deltaMode: 1 }), 800)).toEqual({
      dx: 0,
      dy: 48,
    });
    expect(normaliseWheelDelta(ev({ deltaY: 1, deltaMode: 2 }), 800)).toEqual({
      dx: 0,
      dy: 800,
    });
    expect(looksLikeTrackpad(ev({ deltaY: 3, deltaMode: 1 }))).toBe(false);
    expect(classifyWheel(ev({ deltaY: 3, deltaMode: 1 }), 'auto').kind).toBe(
      'zoom',
    );
  });
});
