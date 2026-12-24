import { useCallback, useEffect, useMemo, useState } from 'react';
import { MAP_NAME_FONT } from '../../../data/mapTextMetrics';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power, ProvinceInfo } from '../../../types/diplomacy';
import { parseLandBorders } from '../layers/landBorders';
import {
  type LandPainting,
  type PaintedLand,
  paintLand,
} from '../layers/landPaint';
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
}

/** Paintings kept, so stepping back through past turns does not paint them again. */
const KEEP = 6;
/** Land changes hands in quick steps when a player pages through past turns: paint the last. */
const SETTLE_MS = 120;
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
 * background when land changes hands. `shown` is null until the first picture is ready, for a
 * look without painted land, and where the browser cannot paint: the provinces then draw their
 * owners as plain tints.
 */
export function useLandPaint(
  provinces: Record<string, ProvinceInfo>,
  ownership: Record<string, Power>,
): LandPaintState {
  const {
    activeSkin,
    allProvinceGeometries,
    art,
    manifest,
    powerMeta,
    powerStyles,
    style,
  } = useMapPack();
  const { owners, key: ownersKey } = useLandOwners(provinces, ownership);
  const paint = style.theme.landPaint;
  const background = art.background?.kind === 'image' && art.background.url;
  const light = art.light?.kind === 'image' && art.light.url;
  const borders = art.borders?.kind === 'svg' ? art.borders.svg : null;
  const fontFamily = style.typography.LAND?.fontFamily ?? MAP_NAME_FONT;

  const painting = useMemo<LandPainting | null>(() => {
    if (!paint || !background || !light || !ownersKey) return null;
    const lands = new Map<Power, PaintedLand>();
    for (const geom of allProvinceGeometries) {
      const owner = owners[geom.id];
      const fill = owner && powerMeta[owner]?.fillColor;
      if (!owner || !fill) continue;
      const land = lands.get(owner) ?? {
        fill,
        wash: powerStyles[owner]?.washColor ?? fill,
        name: (powerMeta[owner].shortName ?? owner).toUpperCase(),
        paths: [],
        homePaths: [],
      };
      land.paths.push(geom.path);
      if (provinces[geom.id]?.home_power === owner)
        land.homePaths.push(geom.path);
      lands.set(owner, land);
    }
    const fronts = parseLandBorders(borders)
      .filter(({ between: [a, b] }) => owners[a] !== owners[b])
      .map(({ d }) => d);
    return {
      background,
      light,
      bounds: manifest.viewBox,
      lands: [...lands.values()],
      fronts,
      paint,
      fontFamily,
    };
  }, [
    paint,
    background,
    light,
    ownersKey,
    owners,
    provinces,
    allProvinceGeometries,
    powerMeta,
    powerStyles,
    borders,
    manifest,
    fontFamily,
  ]);
  const key = painting
    ? `${manifest.id}:${activeSkin}:${background}:${ownersKey}`
    : null;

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
    const timer = setTimeout(() => {
      paintLand(painting, stop.signal)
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
          console.warn(
            'The map could not be painted; showing plain tints',
            err,
          );
          setState(NONE);
        });
    }, SETTLE_MS);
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
    };
  }, [state, background, onNextShown]);
}
