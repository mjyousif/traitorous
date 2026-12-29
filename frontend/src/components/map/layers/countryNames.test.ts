import { describe, expect, it } from 'vitest';
import { fitCountryName, type LandGrid } from './countryNames';

const SIZES = { min: 4, max: 25 };

/** A grid from rectangles of cells: `[x, y, width, height, value]`. */
function grid(...rects: [number, number, number, number, number?][]): LandGrid {
  const [width, height] = [120, 90];
  const cells = new Uint8Array(width * height);
  for (const [x0, y0, w, h, value = 1] of rects) {
    for (let y = y0; y < y0 + h; y++)
      cells.fill(value, y * width + x0, y * width + x0 + w);
  }
  return { cells, width, height };
}

const middle = (fit: ReturnType<typeof fitCountryName>) => [
  (fit!.start[0] + 2 * fit!.control[0] + fit!.end[0]) / 4,
  (fit!.start[1] + 2 * fit!.control[1] + fit!.end[1]) / 4,
];

describe('fitCountryName', () => {
  it('lays the name along the middle of wide land, reading left to right', () => {
    const fit = fitCountryName(grid([10, 30, 100, 24]), 6, SIZES);
    expect(fit).not.toBeNull();
    expect(fit!.end[0]).toBeGreaterThan(fit!.start[0] + 50);
    const [x, y] = middle(fit);
    expect(x).toBeGreaterThan(45);
    expect(x).toBeLessThan(75);
    expect(y).toBeCloseTo(41.5, 0);
    // The capitals fit the depth of the land
    expect(fit!.size * 0.65).toBeLessThan(24);
  });

  it('never grows a name past the largest size', () => {
    expect(fitCountryName(grid([0, 0, 120, 90]), 6, SIZES)!.size).toBe(25);
  });

  it('is written on home land even when a larger conquest lies apart from it', () => {
    const lands = grid([5, 5, 50, 30, 1], [70, 55, 40, 20, 2]);
    expect(middle(fitCountryName(lands, 6, SIZES))[0]).toBeGreaterThan(70);
  });

  it('leaves the name off land too small to hold it', () => {
    expect(fitCountryName(grid([10, 10, 6, 5]), 6, SIZES)).toBeNull();
    expect(fitCountryName(grid(), 6, SIZES)).toBeNull();
  });
});
