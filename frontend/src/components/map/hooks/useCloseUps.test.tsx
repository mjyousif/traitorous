// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLoadedMapPack, setLoadedMapPack } from '../../../map/mapPackStore';
import { type LandPainting, openLandPainter } from '../layers/landPaint';
import { squareUrl, useCloseUps } from './useCloseUps';
import type { MapSquare } from './useCloseView';
import type { LandPaintState } from './useLandPaint';

vi.mock('../layers/landPaint', () => ({ openLandPainter: vi.fn() }));

const open = vi.mocked(openLandPainter);
const paintSquare = vi.fn();
const close = vi.fn();
const BASE = getLoadedMapPack();

const square = (column: number, row: number): MapSquare => ({
  column,
  row,
  box: { x: column * 256, y: row * 256, width: 256, height: 256 },
});
const A = square(1, 1);
const B = square(2, 1);

const picture = (key: string) => ({
  id: 1,
  key,
  url: `blob:board-${key}`,
  background: 'b.webp',
  owners: {},
});
const painted = (key: string, change: Partial<LandPaintState> = {}) => ({
  shown: picture(key),
  coming: [],
  onCovered: () => {},
  waiting: false,
  tintsLeave: false,
  owners: {},
  painting: { background: key } as LandPainting,
  paintingKey: key,
  ...change,
});

const draw = (land: LandPaintState, squares: MapSquare[]) =>
  renderHook(
    (props: { land: LandPaintState; squares: MapSquare[] }) =>
      useCloseUps(props.land, props.squares),
    { initialProps: { land, squares } },
  );

beforeEach(() => {
  let n = 0;
  close.mockReset();
  paintSquare.mockReset().mockImplementation(async () => new Blob(['square']));
  open
    .mockReset()
    .mockResolvedValue({ paintBoard: vi.fn(), paintSquare, close });
  URL.createObjectURL = vi.fn(() => `blob:square-${++n}`);
  URL.revokeObjectURL = vi.fn();
  const pack = structuredClone(BASE);
  pack.art.light = {
    kind: 'image',
    url: 'https://maps.test/light.webp?v=7',
    tileSize: 256,
  };
  setLoadedMapPack(pack);
});
afterEach(() => setLoadedMapPack(BASE));

describe('squareUrl', () => {
  it('finds a square beside the whole picture, whatever follows its name', () => {
    expect(squareUrl('art/light.webp', A)).toBe('art/light/1-1.webp');
    expect(squareUrl('https://maps.test/a.b/light.webp?v=7', B)).toBe(
      'https://maps.test/a.b/light/2-1.webp?v=7',
    );
  });
});

describe('useCloseUps', () => {
  it('loads nothing until squares are asked for', async () => {
    const { result, rerender } = draw(painted('one'), []);
    expect(open).not.toHaveBeenCalled();
    rerender({ land: painted('one'), squares: [A, B] });
    await waitFor(() => expect(result.current).toHaveLength(2));
    expect(paintSquare.mock.calls.map(([url]) => url)).toEqual([
      'https://maps.test/light/1-1.webp?v=7',
      'https://maps.test/light/2-1.webp?v=7',
    ]);
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  });

  it('waits for the board itself to be painted', async () => {
    const land = painted('one', { shown: null });
    const { result, rerender } = draw(land, [A]);
    rerender({ land: { ...land, coming: [picture('one')] }, squares: [A] });
    await act(async () => {});
    expect(open).not.toHaveBeenCalled();
    rerender({ land: painted('one'), squares: [A] });
    await waitFor(() => expect(result.current).toHaveLength(1));
  });

  it('takes a square off when it leaves the screen, and has it ready when it is back', async () => {
    const land = painted('one');
    const { result, rerender } = draw(land, [A]);
    await waitFor(() => expect(result.current).toHaveLength(1));
    const [first] = result.current;
    rerender({ land, squares: [B] });
    await waitFor(() => expect(result.current[0]?.column).toBe(2));
    expect(result.current).toHaveLength(1);
    rerender({ land, squares: [A] });
    expect(result.current).toEqual([first]);
    expect(paintSquare).toHaveBeenCalledTimes(2);
  });

  it('keeps the old squares until the new land covers them, then paints them again', async () => {
    const { result, rerender, unmount } = draw(painted('one'), [A]);
    await waitFor(() => expect(result.current).toHaveLength(1));
    const [old] = result.current;
    const shown = picture('one');
    rerender({ land: painted('two', { shown }), squares: [A] });
    const coming = [picture('two')];
    rerender({ land: painted('two', { shown, coming }), squares: [A] });
    await act(async () => {});
    expect(result.current).toEqual([old]);
    expect(open).toHaveBeenCalledTimes(1);

    rerender({ land: painted('two'), squares: [A] });
    expect(result.current).toEqual([]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(old.url);
    await waitFor(() => expect(result.current).toHaveLength(1));
    const last = result.current[0].url;
    expect(last).not.toBe(old.url);
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(last);
  });

  it('draws nothing over a square of open sea, and does not ask for it twice', async () => {
    paintSquare.mockResolvedValue(null);
    const land = painted('one');
    const { result, rerender } = draw(land, [A]);
    await waitFor(() => expect(close).toHaveBeenCalled());
    rerender({ land, squares: [A, { ...A }] });
    await act(async () => {});
    expect(result.current).toEqual([]);
    expect(paintSquare).toHaveBeenCalledTimes(1);
  });

  it('keeps the softer board when a square cannot be loaded', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    paintSquare.mockRejectedValue(new Error('404'));
    const { result } = draw(painted('one'), [A]);
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(result.current).toEqual([]);
    expect(close).toHaveBeenCalled();
    warn.mockRestore();
  });
});
