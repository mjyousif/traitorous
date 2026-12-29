import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power, ProvinceInfo } from '../../../types/diplomacy';
import { type LandPainting, openLandPainter } from '../layers/landPaint';
import { describePainting, snowAfter } from '../layers/landPainting';
import { type LandOwners, useLandOwners } from './useLandOwners';

export interface PaintedMap {
  /** Names what it shows: the map, the look, the owners and the snow. */
  key: string;
  url: string;
  /** The background art it was painted on, which tells one look's pictures from another's. */
  background: string;
  owners: LandOwners;
}

/** A picture on the board. The same one can lie on it twice while a player pages back and forth. */
export interface PaintedLayer extends PaintedMap {
  id: number;
}

export interface LandPaintState {
  /** The picture on the board, or null while there is only the look's background art. */
  shown: PaintedLayer | null;
  /** Newer pictures fading in over it, the newest last. */
  coming: PaintedLayer[];
  /** Called once a coming picture hides those under it, which then go. */
  onCovered: (id: number) => void;
  /**
   * Whether the land waits for its new picture, so that a change of hands comes up with it in one
   * fade. When the picture takes too long, provinces with a new owner get a plain tint meanwhile.
   */
  waiting: boolean;
  /** Those plain tints are up, and go as the late picture comes in. */
  tintsLeave: boolean;
  /** Who to draw the land and its borders for: while it waits, the owners in the newest picture. */
  owners: LandOwners;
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
/** How long the board may show the owners of the turn before. */
const WAIT_MS = 2500;
/** Pictures fading in at once; paging fast through past turns drops the oldest. */
const MOST_COMING = 3;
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

const NONE = { shown: null, coming: [] };

let layers = 0;
const asLayer = (picture: PaintedMap): PaintedLayer => {
  layers += 1;
  return { ...picture, id: layers };
};

/**
 * The look's painted land (`theme.landPaint`) for the owners on the board, painted again in the
 * background when land changes hands or the season's snow does. `shown` is null until the first
 * picture is up, for a look without painted land, and where the browser cannot paint: the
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
  const snowNext = latest && snowAfter(season, pack);
  // Every board update brings new province objects. The key says what of them is painted.
  const painting = useMemo(() => latest, [key]);

  const [state, setState] = useState<Pick<LandPaintState, 'shown' | 'coming'>>(
    () => {
      const ready = key ? recall(key) : null;
      return { shown: ready && asLayer(ready), coming: [] };
    },
  );
  /** The painting that did not come in time, or at all. */
  const [late, setLate] = useState<string | null>(null);

  useEffect(() => {
    if (!painting || !key) {
      setState(NONE);
      return;
    }
    const show = (picture: PaintedMap) => {
      const layer = asLayer(picture);
      setState((now) => {
        const top = now.coming.at(-1) ?? now.shown;
        if (top?.key === layer.key) return now;
        const coming = [...now.coming, layer].slice(-MOST_COMING);
        return { shown: now.shown, coming };
      });
    };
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
            key,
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
          setLate(key);
        });
    timer = setTimeout(paint, SETTLE_MS, 0);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [painting, key, owners]);

  const onCovered = useCallback(
    (id: number) =>
      setState((now) => {
        const at = now.coming.findIndex((layer) => layer.id === id);
        if (at < 0) return now;
        return { shown: now.coming[at], coming: now.coming.slice(at + 1) };
      }),
    [],
  );

  // A picture of the look the map was in before is not shown under the new look's lines.
  const { shown, coming } = useMemo(() => {
    const current = (layer: PaintedLayer | null) =>
      layer?.background === background ? layer : null;
    return {
      shown: current(state.shown),
      coming: state.coming.filter((layer) => current(layer)),
    };
  }, [state, background]);

  const settled = shown?.key === key && coming.length === 0;
  useEffect(() => {
    if (!key) return;
    if (settled) {
      setLate(null);
      return;
    }
    const timer = setTimeout(() => setLate(key), WAIT_MS);
    return () => clearTimeout(timer);
  }, [key, settled]);

  // Fetched now, the next season's snow does not hold up the turn that needs it.
  useEffect(() => {
    if (settled && snowNext) fetch(snowNext).catch(() => {});
  }, [settled, snowNext]);

  const tintsLeave = late === key && coming.at(-1)?.key === key;
  const waiting = key !== null && !settled && (late !== key || tintsLeave);
  const drawnFor = (waiting && (coming.at(-1) ?? shown)?.owners) || owners;
  return useMemo(
    () => ({
      shown,
      coming,
      onCovered,
      waiting,
      tintsLeave,
      owners: drawnFor,
      painting,
      paintingKey: key,
    }),
    [shown, coming, onCovered, waiting, tintsLeave, drawnFor, painting, key],
  );
}
