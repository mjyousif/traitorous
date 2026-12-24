// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { paintTerritoryWash } from './territoryWash';

const BOUNDS = { x: 10, y: 20, width: 100, height: 60 };
const WASH = { width: 12, opacity: 0.8 };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('paintTerritoryWash', () => {
  it('paints nothing where the browser has no canvas paths', () => {
    vi.stubGlobal('Path2D', undefined);
    expect(paintTerritoryWash([], BOUNDS, WASH)).toBeNull();
  });

  it("casts each power's own colour inward, scaled with the image", () => {
    vi.stubGlobal('Path2D', class {});
    const shadows: { color: string; blur: number }[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => {
        const ctx = {
          shadowColor: 'transparent',
          shadowBlur: 0,
          setTransform: vi.fn(),
          fillRect: vi.fn(),
          clearRect: vi.fn(),
          fill: vi.fn(),
          stroke: vi.fn(),
          drawImage: () => {
            if (ctx.shadowColor !== 'transparent')
              shadows.push({ color: ctx.shadowColor, blur: ctx.shadowBlur });
          },
        };
        return ctx as unknown as null;
      },
    );
    const image = paintTerritoryWash(
      [
        { color: '#a23b2c', paths: ['M0 0'] },
        { color: '#3c8e6c', paths: ['M1 1', 'M2 2'] },
      ],
      BOUNDS,
      WASH,
    );
    expect([image?.width, image?.height]).toEqual([150, 90]);
    expect([...new Set(shadows.map((s) => s.color))]).toEqual([
      '#a23b2c',
      '#3c8e6c',
    ]);
    // Twice the reach, in image pixels: a canvas blur fades over half its size each way.
    expect(new Set(shadows.map((s) => s.blur))).toEqual(new Set([36]));
  });
});
