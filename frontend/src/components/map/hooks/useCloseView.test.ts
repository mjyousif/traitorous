import { describe, expect, it } from 'vitest';
import { squaresInView } from './useCloseView';

const BOUNDS = { x: 0, y: 0, width: 1000, height: 600 };
const SCREEN = { width: 1000, height: 600 };
const OPTIONS = {
  viewBoxWidth: BOUNDS.width,
  viewBoxHeight: BOUNDS.height,
  centerX: 500,
  centerY: 300,
};

const inView = (
  camera: { x: number; y: number; zoom: number },
  pixelRatio = 1,
  screen = SCREEN,
) => squaresInView(screen, camera, OPTIONS, BOUNDS, 256, pixelRatio);
const names = (squares: ReturnType<typeof inView>) =>
  squares.map(({ column, row }) => `${column}-${row}`);

describe('squaresInView', () => {
  it("asks for nothing while the board's own picture is sharp enough", () => {
    expect(inView({ x: 0, y: 0, zoom: 1 })).toEqual([]);
    expect(inView({ x: 0, y: 0, zoom: 1 }, 2)).toEqual([]);
    expect(inView({ x: 0, y: 0, zoom: 4 }, 1, { width: 0, height: 0 })).toEqual(
      [],
    );
  });

  it('counts the pixels of a sharp screen', () => {
    expect(inView({ x: 0, y: 0, zoom: 2 }, 1)).toEqual([]);
    expect(inView({ x: 0, y: 0, zoom: 2 }, 2)).not.toEqual([]);
  });

  it('takes only the squares on screen, the ones nearest the middle first', () => {
    // At 4x the screen shows x 375 to 625 and y 225 to 375
    const squares = inView({ x: 0, y: 0, zoom: 4 });
    expect([...names(squares)].sort()).toEqual(['1-0', '1-1', '2-0', '2-1']);
    expect(names(squares)[0]).toBe('1-1');
  });

  it('follows the camera and stops at the edge of the map', () => {
    // Panned to the bottom right corner: the last squares are cut to the map
    const squares = inView({ x: -1500, y: -900, zoom: 4 });
    expect([...names(squares)].sort()).toEqual(['2-1', '2-2', '3-1', '3-2']);
    const corner = squares.find(({ column, row }) => column === 3 && row === 2);
    expect(corner?.box).toEqual({ x: 768, y: 512, width: 232, height: 88 });
  });
});
