// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLoadedMapPack, setLoadedMapPack } from '../../../map/mapPackStore';
import { FRANCE_PROVINCES } from '../../../test/mapFixtures';
import type { Power } from '../../../types/diplomacy';
import type { LoadedMapPack } from '../../../types/mapPack';
import { openLandPainter } from '../layers/landPaint';
import { type LandPaintState, useLandPaint } from './useLandPaint';

vi.mock('../layers/landPaint', () => ({ openLandPainter: vi.fn() }));

const open = vi.mocked(openLandPainter);
const paint = vi.fn(async () => new Blob(['map']));
const close = vi.fn();
const BASE = getLoadedMapPack();
let looks = 0;

/** A look with painted land, on background art of its own so no test sees another's pictures. */
function usePaintedLook(change?: (pack: LoadedMapPack) => void) {
  const pack = structuredClone(BASE);
  looks += 1;
  pack.art.background = { kind: 'image', url: `background-${looks}.webp` };
  pack.art.light = { kind: 'image', url: 'light.webp' };
  pack.art.borders = {
    kind: 'svg',
    svg: '<svg><path data-between="BUR PAR" d="M0 0L1 1"/><path data-between="PAR PIC" d="M2 2L3 3"/></svg>',
  };
  pack.style.theme.landPaint = { washWidth: 12 };
  pack.powerStyles.FRANCE = {
    ...pack.powerStyles.FRANCE,
    washColor: '#123456',
  };
  change?.(pack);
  setLoadedMapPack(pack);
}

const draw = (ownership: Record<string, Power>) =>
  renderHook(
    (props: Record<string, Power>) =>
      useLandPaint(FRANCE_PROVINCES, props, 'Spring'),
    { initialProps: ownership },
  );

const inSeason = (season: string) =>
  renderHook(
    (props: { season: string }) =>
      useLandPaint(FRANCE_PROVINCES, HELD, props.season),
    { initialProps: { season } },
  );

type Result = { current: LandPaintState };
const newest = ({ current }: Result) => current.coming.at(-1);
const pause = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** The newest picture has faded in. */
const cover = (result: Result) =>
  act(() => result.current.onCovered(newest(result)!.id));

const HELD: Record<string, Power> = {
  PAR: 'FRANCE',
  BUR: 'FRANCE',
  PIC: 'GERMANY',
};

beforeEach(() => {
  let n = 0;
  close.mockReset();
  paint.mockReset().mockResolvedValue(new Blob(['map']));
  open.mockReset().mockResolvedValue({
    paintBoard: paint,
    paintSquare: vi.fn(),
    close,
  });
  URL.createObjectURL = vi.fn(() => `blob:map-${looks}-${++n}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
  setLoadedMapPack(BASE);
});

describe('useLandPaint', () => {
  it('paints nothing for a look without painted land', async () => {
    const { result } = draw(HELD);
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(open).not.toHaveBeenCalled();
    expect(result.current.shown).toBeNull();
  });

  it("paints each power's land in its colours and brings the picture in over the board", async () => {
    usePaintedLook();
    const { result } = draw(HELD);
    expect(result.current).toMatchObject({ shown: null, coming: [] });
    await waitFor(() => expect(result.current.coming).toHaveLength(1));
    const [{ lands, fronts, background }] = open.mock.calls[0];
    expect(background).toBe(`background-${looks}.webp`);
    const france = lands.find((land) => land.name === 'FRANCE')!;
    expect(france.wash).toBe('#123456');
    expect(france.paths.length).toBeGreaterThanOrEqual(2);
    expect(france.homePaths?.length).toBeGreaterThan(0);
    // Only the border where two powers meet is a front
    expect(fronts).toEqual(['M2 2L3 3']);
    // Its canvas and pictures are let go once the board is painted
    expect(close).toHaveBeenCalledTimes(1);

    expect(result.current).toMatchObject({ shown: null, waiting: true });
    cover(result);
    expect(result.current).toMatchObject({ coming: [], waiting: false });
    expect(result.current.shown?.owners).toMatchObject(HELD);
  });

  it('keeps the old land and its owners up until the new picture is ready', async () => {
    vi.useFakeTimers();
    usePaintedLook();
    const { result, rerender } = draw(HELD);
    await pause(200);
    cover(result);
    const first = result.current.shown;

    // A board update that moves no land paints nothing
    rerender({ ...HELD });
    expect(result.current).toMatchObject({ coming: [], waiting: false });

    rerender({ ...HELD, PIC: 'FRANCE' });
    expect(result.current).toMatchObject({ coming: [], waiting: true });
    expect(result.current.shown).toBe(first);
    expect(result.current.owners.PIC).toBe('GERMANY');

    await pause(200);
    // Its borders move as it starts to come up, over the old picture
    expect(result.current.shown).toBe(first);
    expect(result.current.owners.PIC).toBe('FRANCE');
    cover(result);
    expect(result.current.shown?.owners.PIC).toBe('FRANCE');
    expect(paint).toHaveBeenCalledTimes(2);
  });

  it('gives up waiting when a picture takes too long, but not for good', async () => {
    vi.useFakeTimers();
    usePaintedLook();
    const { result, rerender } = draw(HELD);
    await pause(200);
    cover(result);

    const taken: Record<string, Power> = { ...HELD, PIC: 'FRANCE' };
    let finish = (_: Blob) => {};
    paint.mockReturnValueOnce(
      new Promise<Blob>((resolve) => {
        finish = resolve;
      }),
    );
    rerender(taken);
    await pause(2000);
    expect(result.current.waiting).toBe(true);
    await pause(1000);
    expect(result.current.waiting).toBe(false);
    expect(result.current.owners.PIC).toBe('FRANCE');

    finish(new Blob(['map']));
    await pause(0);
    // The plain tints make way for the picture as it comes in
    expect(result.current).toMatchObject({ waiting: true, tintsLeave: true });
    cover(result);
    expect(result.current).toMatchObject({ waiting: false, tintsLeave: false });
    rerender(HELD);
    cover(result);
    rerender(taken);
    expect(result.current.waiting).toBe(true);
  });

  it('has past turns ready, however quickly a player pages back and forth', async () => {
    vi.useFakeTimers();
    usePaintedLook();
    const taken: Record<string, Power> = { ...HELD, PIC: 'FRANCE' };
    const { result, rerender } = draw(HELD);
    await pause(200);
    cover(result);
    const first = result.current.shown!;
    rerender(taken);
    await pause(200);

    // Back before the new one is fully up: the old picture comes in over it again
    rerender(HELD);
    expect(result.current.coming.map(({ url }) => url)).toEqual([
      expect.not.stringContaining(first.url),
      first.url,
    ]);
    for (const turn of [taken, HELD, taken, HELD]) rerender(turn);
    expect(result.current.coming).toHaveLength(3);
    const ids = result.current.coming.map(({ id }) => id);
    expect(new Set([first.id, ...ids]).size).toBe(4);
    cover(result);
    expect(result.current).toMatchObject({ coming: [], waiting: false });
    expect(result.current.shown?.url).toBe(first.url);
    expect(paint).toHaveBeenCalledTimes(2);
  });

  it("paints each season as a picture of its own, and fetches the next one's snow ahead", async () => {
    const fetched = vi.spyOn(window, 'fetch').mockResolvedValue(new Response());
    usePaintedLook((pack) => {
      pack.art.snowFall = { kind: 'image', url: 'fall.webp' };
      pack.art.snowWinter = { kind: 'image', url: 'winter.webp' };
      pack.style.theme.landPaint = { washWidth: 12, snowInk: '#ffffff' };
    });
    const { result, rerender } = inSeason('Fall');
    await waitFor(() => expect(result.current.coming).toHaveLength(1));
    // Not while the board itself still needs its pictures
    expect(fetched).not.toHaveBeenCalled();
    cover(result);
    expect(fetched.mock.calls).toEqual([['winter.webp']]);
    const fall = result.current.shown!;
    expect(open.mock.calls[0][0].snow).toBe('fall.webp');

    rerender({ season: 'Winter' });
    await waitFor(() => expect(result.current.coming).toHaveLength(1));
    expect(open.mock.calls[1][0].snow).toBe('winter.webp');
    cover(result);

    rerender({ season: 'Fall' });
    expect(newest(result)?.url).toBe(fall.url);
    expect(open).toHaveBeenCalledTimes(2);
    fetched.mockRestore();
  });

  it('does not paint again for a new season in a look without snow', async () => {
    vi.useFakeTimers();
    usePaintedLook();
    const { result, rerender } = inSeason('Fall');
    await pause(200);
    cover(result);
    const { shown } = result.current;
    rerender({ season: 'Winter' });
    await pause(200);
    expect(result.current).toMatchObject({ shown, coming: [] });
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('tries again when a picture fails to load', async () => {
    vi.useFakeTimers();
    usePaintedLook();
    open.mockRejectedValueOnce(new Error('light.webp: HTTP 502'));
    const { result } = draw(HELD);
    await pause(500);
    expect(result.current).toMatchObject({ shown: null, coming: [] });
    await pause(1000);
    expect(open).toHaveBeenCalledTimes(2);
    expect(result.current.coming).toHaveLength(1);
  });

  it('leaves the plain tints when the browser cannot paint', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    usePaintedLook();
    open.mockRejectedValue(new Error('No 2D canvas'));
    const { result } = draw(HELD);
    await pause(20_000);
    expect(open).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({
      shown: null,
      coming: [],
      waiting: false,
    });
    warn.mockRestore();
  });
});
