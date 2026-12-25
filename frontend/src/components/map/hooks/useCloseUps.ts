import { useEffect, useMemo, useRef, useState } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import { type LandPainter, openLandPainter } from '../layers/landPaint';
import type { MapSquare } from './useCloseView';
import type { LandPaintState } from './useLandPaint';

const NOTHING = { key: null, done: [] };

/** One square of the painted map at twice the sharpness, on top of the board's own picture. */
export interface CloseUp extends MapSquare {
  url: string;
}

/** `light.webp` keeps its close-up squares in `light/`; the address may end in `?v=…`. */
export function squareUrl(url: string, { column, row }: MapSquare): string {
  return url.replace(/(\.\w+)(\?.*)?$/, `/${column}-${row}$1$2`);
}

const name = ({ column, row }: MapSquare) => `${column}-${row}`;

/**
 * Sharper pictures of the squares on screen, painted one after another from the look's close-up
 * art, which is loaded only now. They belong to one painting: when land changes hands they stay
 * until the board's new picture covers them, and are painted again after it.
 */
export function useCloseUps(
  { painting, paintingKey, shown, coming }: LandPaintState,
  squares: MapSquare[],
): CloseUp[] {
  const { art } = useMapPack();
  const light = art.light?.kind === 'image' ? art.light.url : null;
  const [ups, setUps] = useState<{ key: string | null; done: CloseUp[] }>(
    NOTHING,
  );
  /** What is painted already, `null` for a square that is all sea. */
  const madeRef = useRef(new Map<string, CloseUp | null>());
  const shownKey = shown?.key ?? null;
  const ready = shownKey === paintingKey && coming.length === 0;

  // Everything made for one painting goes with it.
  useEffect(() => {
    const made = new Map<string, CloseUp | null>();
    madeRef.current = made;
    return () => {
      setUps(NOTHING);
      for (const up of made.values()) if (up) URL.revokeObjectURL(up.url);
    };
  }, [shownKey]);

  useEffect(() => {
    if (!painting || !light || !ready || squares.length === 0) return;
    const made = madeRef.current;
    const missing = squares.filter((square) => !made.has(name(square)));
    if (missing.length === 0) return;
    const stop = new AbortController();
    let painter: LandPainter | null = null;
    const run = async () => {
      painter = await openLandPainter(painting, stop.signal);
      for (const square of missing) {
        const blob = await painter.paintSquare(
          squareUrl(light, square),
          square.box,
        );
        // Its place in `made` is gone too once the land has changed hands.
        stop.signal.throwIfAborted();
        const up = blob && { ...square, url: URL.createObjectURL(blob) };
        made.set(name(square), up);
        if (up)
          setUps(({ key, done }) => ({
            key: paintingKey,
            done: key === paintingKey ? [...done, up] : [up],
          }));
      }
    };
    run()
      .catch((err: unknown) => {
        // The board's own picture stays, only softer.
        if (!stop.signal.aborted)
          console.warn('A close-up of the map could not be painted', err);
      })
      .finally(() => painter?.close());
    return () => stop.abort();
  }, [painting, paintingKey, light, ready, squares]);

  // Squares off screen are left out, which frees their memory; coming back they are ready.
  return useMemo(() => {
    if (ups.key !== shownKey) return [];
    const onScreen = new Set(squares.map(name));
    return ups.done.filter((up) => onScreen.has(name(up)));
  }, [ups, shownKey, squares]);
}
