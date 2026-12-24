// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLoadedMapPack, setLoadedMapPack } from '../../../map/mapPackStore';
import { FRANCE_PROVINCES } from '../../../test/mapFixtures';
import type { Power } from '../../../types/diplomacy';
import type { LoadedMapPack } from '../../../types/mapPack';
import { openLandPainter } from '../layers/landPaint';
import { useLandPaint } from './useLandPaint';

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
    (props: Record<string, Power>) => useLandPaint(FRANCE_PROVINCES, props),
    { initialProps: ownership },
  );

const inWinter = (winter: boolean) =>
  renderHook(
    (props: { winter: boolean }) =>
      useLandPaint(FRANCE_PROVINCES, HELD, props.winter),
    { initialProps: { winter } },
  );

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
afterEach(() => setLoadedMapPack(BASE));

describe('useLandPaint', () => {
  it('paints nothing for a look without painted land', async () => {
    const { result } = draw(HELD);
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(open).not.toHaveBeenCalled();
    expect(result.current.shown).toBeNull();
  });

  it("paints each power's land in its colours and offers the picture until it is on screen", async () => {
    usePaintedLook();
    const { result } = draw(HELD);
    expect(result.current).toMatchObject({ shown: null, next: null });
    await waitFor(() => expect(result.current.next).not.toBeNull());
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

    expect(result.current.shown).toBeNull();
    act(() => result.current.onNextShown());
    expect(result.current.next).toBeNull();
    expect(result.current.shown?.owners).toMatchObject(HELD);
  });

  it('paints again only when land changes hands, and keeps past pictures', async () => {
    usePaintedLook();
    const { result, rerender } = draw(HELD);
    await waitFor(() => expect(result.current.next).not.toBeNull());
    act(() => result.current.onNextShown());
    const first = result.current.shown;

    rerender({ ...HELD });
    expect(result.current).toMatchObject({ shown: first, next: null });

    rerender({ ...HELD, PIC: 'FRANCE' });
    // The old picture stays up while the new one is painted
    expect(result.current.shown).toBe(first);
    await waitFor(() => expect(result.current.next).not.toBeNull());
    expect(paint).toHaveBeenCalledTimes(2);
    act(() => result.current.onNextShown());

    rerender(HELD);
    await waitFor(() => expect(result.current.next).toBe(first));
    expect(paint).toHaveBeenCalledTimes(2);
  });

  it('paints winter as a picture of its own, and has the autumn one ready after it', async () => {
    usePaintedLook((pack) => {
      pack.art.snow = { kind: 'image', url: 'snow.webp' };
      pack.style.theme.landPaint = { washWidth: 12, snowInk: '#ffffff' };
    });
    const { result, rerender } = inWinter(false);
    await waitFor(() => expect(result.current.next).not.toBeNull());
    act(() => result.current.onNextShown());
    const autumn = result.current.shown;
    expect(open.mock.calls[0][0].snow).toBeNull();

    rerender({ winter: true });
    await waitFor(() => expect(result.current.next).not.toBeNull());
    expect(open.mock.calls[1][0].snow).toBe('snow.webp');
    act(() => result.current.onNextShown());

    rerender({ winter: false });
    await waitFor(() => expect(result.current.next).toBe(autumn));
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('does not paint again for winter in a look without snow', async () => {
    usePaintedLook();
    const { result, rerender } = inWinter(false);
    await waitFor(() => expect(result.current.next).not.toBeNull());
    act(() => result.current.onNextShown());
    const { shown } = result.current;
    rerender({ winter: true });
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(result.current).toMatchObject({ shown, next: null });
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('leaves the plain tints when the browser cannot paint', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    usePaintedLook();
    open.mockRejectedValue(new Error('No 2D canvas'));
    const { result } = draw(HELD);
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(result.current).toMatchObject({ shown: null, next: null });
    warn.mockRestore();
  });
});
