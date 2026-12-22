import { describe, expect, it } from 'vitest';
import {
  DESK_COLOR,
  deskPaletteForTheme,
  premultipliedStops,
} from './deskPainting';

describe('premultipliedStops', () => {
  it('keeps both end stops as given', () => {
    const stops = premultipliedStops([
      [0, [255, 214, 153, 0.08]],
      [1, [5, 2, 1, 0.92]],
    ]);
    expect(stops[0]).toEqual([0, [255, 214, 153, 0.08]]);
    expect(stops.at(-1)).toEqual([1, [5, 2, 1, 0.92]]);
  });

  it('blends in premultiplied alpha, as CSS gradients do', () => {
    // Halfway from faint white to solid black: CSS gives black at half alpha. Blending the plain
    // colours would give mid-grey, which a canvas draws visibly lighter.
    const stops = premultipliedStops(
      [
        [0, [255, 255, 255, 0]],
        [1, [0, 0, 0, 1]],
      ],
      2,
    );
    expect(stops[1]).toEqual([0.5, [0, 0, 0, 0.5]]);
  });

  it('runs through every segment once, with no repeated offsets', () => {
    const stops = premultipliedStops(
      [
        [0, [255, 214, 153, 0.08]],
        [0.68, [18, 6, 3, 0.55]],
        [1, [5, 2, 1, 0.92]],
      ],
      4,
    );
    const offsets = stops.map(([offset]) => offset);
    expect(offsets).toHaveLength(9);
    expect(offsets).toContain(0.68);
    for (let i = 1; i < offsets.length; i++) {
      expect(offsets[i]).toBeGreaterThan(offsets[i - 1]);
    }
  });
});

describe('deskPaletteForTheme', () => {
  it('keeps mahogany and frame shadow for default and other themes', () => {
    const def = deskPaletteForTheme(undefined);
    expect(def.base).toBe(DESK_COLOR);
    expect(def.frameShadow).not.toBeNull();
    expect(deskPaletteForTheme('aero').base).toBe(DESK_COLOR);
  });

  it('uses umber desk with no inner frame shadow for 1901', () => {
    const desk = deskPaletteForTheme('1901');
    expect(desk.base).toBe('#1c130b');
    expect(desk.frameShadow).toBeNull();
  });
});
