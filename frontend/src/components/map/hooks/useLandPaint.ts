import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power, ProvinceInfo } from '../../../types/diplomacy';
import { type LandPainting, openLandPainter } from '../layers/landPaint';
import { describePainting } from '../layers/landPainting';
import { type LandOwners, useLandOwners } from './useLandOwners';

export interface PaintedMap {
  url: string;
  /** The background art it was painted on, which tells one look's pictures from another's. */
  background: string;
  /** The owners the picture shows. A province held by someone else since needs its own tint. */
  owners: LandOwners;
}

export interface LandPaintState {
  /** The picture on the board, and the one drawn over it until it is on screen. */
  shown: PaintedMap | null;
  next: PaintedMap | null;
  /** Called once `next` is on screen, so the one under it can go. */
  onNextShown: () => void;
  /** What is painted, for the close-ups (`useCloseUps`), and a key that names it. */
  painting: LandPainting | null;
  paintingKey: string | null;
}

/** Paintings kept, so stepping back through past turns does not paint them again. */
const KEEP = 6;
/** Land changes hands in quick steps when a player pages through past turns: paint the last. */
const SETTLE_MS = 120;
/** A picture that failed to load is tried again after these waits, then left at plain tints. */
const RETRY_MS = [1000, 4000];
const pictures = new Map<string, PaintedMap>();

function keep(key: string, picture: PaintedMap) {
  pictures.set(key, picture);
  for (const [old, { url }] of pictures) {
    if (pictures.size <= KEEP) break;
    pictures.delete(old);
    URL.revokeObjectURL(url);
  }
}

/** Moves a picture to the newest end, so the one on screen is never the one let go. */
function recall(key: string): PaintedMap | null {
  const picture = pictures.get(key);
  if (!picture) return null;
  pictures.delete(key);
  pictures.set(key, picture);
  return picture;
}

const NONE = { shown: null, next: null };

/**
 * The look's painted land (`theme.landPaint`) for the owners on the board, painted again in the
 * background when land changes hands or the season's snow does. `shown` is null until the first
 * picture is ready, for a look without painted land, and where the browser cannot paint: the
 * provinces then draw their owners as plain tints.
 */
export function useLandPaint(
  provinces: Record<string, ProvinceInfo>,
  ownership: Record<string, Power>,
  season: string,
): LandPaintState {
  const pack = useMapPack();
  const { activeSkin, art, manifest } = pack;
  const background = art.background?.kind === 'image' && art.background.url;
  const { owners, key: ownersKey } = useLandOwners(provinces, ownership);
  const latest = useMemo(
    () => describePainting(pack, provinces, owners, season),
    [pack, provinces, owners, season],
  );
  const key = latest
    ? `${manifest.id}:${activeSkin}:${latest.background}:${latest.snow ?? ''}:${ownersKey}`
    : null;
  // Every board update brings new province objects. The key says what of them is painted.
  const painting = useMemo(() => latest, [key]);

  const [state, setState] = useState<{
    shown: PaintedMap | null;
    next: PaintedMap | null;
  }>(() => ({ shown: key ? recall(key) : null, next: null }));

  useEffect(() => {
    if (!painting || !key) {
      setState(NONE);
      return;
    }
    const show = (picture: PaintedMap) =>
      setState(({ shown }) =>
        shown?.url === picture.url
          ? { shown, next: null }
          : { shown, next: picture },
      );
    const ready = recall(key);
    if (ready) {
      show(ready);
      return;
    }
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const paint = (failed: number) =>
      openLandPainter(painting, stop.signal)
        .then((painter) => painter.paintBoard().finally(painter.close))
        .then((blob) => {
          const picture = {
            url: URL.createObjectURL(blob),
            background: painting.background,
            owners,
          };
          keep(key, picture);
          show(picture);
        })
        .catch((err: unknown) => {
          if (stop.signal.aborted) return;
          if (failed < RETRY_MS.length) {
            timer = setTimeout(paint, RETRY_MS[failed], failed + 1);
            return;
          }
          console.warn(
            'The map could not be painted; showing plain tints',
            err,
          );
          setState(NONE);
        });
    timer = setTimeout(paint, SETTLE_MS, 0);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [painting, key, owners]);

  const onNextShown = useCallback(
    () => setState(({ shown, next }) => ({ shown: next ?? shown, next: null })),
    [],
  );
  // A picture of the look the map was in before is not shown under the new look's lines.
  return useMemo(() => {
    const current = (picture: PaintedMap | null) =>
      picture?.background === background ? picture : null;
    return {
      shown: current(state.shown),
      next: current(state.next),
      onNextShown,
      painting,
      paintingKey: key,
    };
  }, [state, background, onNextShown, painting, key]);
}
