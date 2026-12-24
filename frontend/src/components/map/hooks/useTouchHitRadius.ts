import { useMemo } from 'react';
import type { Power, Unit } from '../../../types/diplomacy';
import type { Point } from '../../../types/mapPack';
import {
  compactHitRadius,
  halfNearestDistances,
} from '../../../utils/mapCameraHelpers';
import { type PieceFrame, usePieceScale } from '../../MapPiece';

export interface UseTouchHitRadiusOptions {
  compact: boolean;
  units: Unit[];
  controllableBuildHomes: Record<string, Power>;
  getUnitPoint: (unit: Unit) => Point;
  getProvincePoint: (provCode: string, coast?: string | null) => Point;
  /** Screen pixels per board unit once the zoom settles (the camera's `touchPxPerUnit`). */
  touchPxPerUnit: number;
  /** A unit is selected and the next tap says where its order goes. */
  pickingTarget: boolean;
}

/**
 * How big each piece's tap target is on a phone: at least a finger's width on screen, but never
 * reaching a neighbour's. Returns 0 on a wide screen, where pieces keep their own hit areas, and
 * while the player picks a target: a grown circle reaches over the border into provinces with no
 * piece of their own, so a tap there would order the wrong move (#973). The province under the
 * finger answers instead, which also reaches any unit standing in it.
 */
export function useTouchHitRadius({
  compact,
  units,
  controllableBuildHomes,
  getUnitPoint,
  getProvincePoint,
  touchPxPerUnit,
  pickingTarget,
}: UseTouchHitRadiusOptions): (pieceId: string, frame: PieceFrame) => number {
  // The hit area is drawn inside the piece's scaled group, so it is worked out in board units
  // and divided back out.
  const pieceScale = usePieceScale();
  // Phone: how far each piece's tap target may grow before it would reach a neighbour's.
  const touchHitCaps = useMemo(() => {
    if (!compact || pickingTarget) return null;
    const points: Record<string, Point> = {};
    for (const u of units) points[u.id] = getUnitPoint(u);
    for (const [homeProv, pwr] of Object.entries(controllableBuildHomes)) {
      points[`BUILD_${pwr}_${homeProv}`] = getProvincePoint(homeProv);
    }
    return halfNearestDistances(points);
  }, [
    compact,
    pickingTarget,
    units,
    controllableBuildHomes,
    getUnitPoint,
    getProvincePoint,
  ]);

  // The extra tap radius a piece gets on a phone, or 0 for its own hit area.
  return (pieceId: string, frame: PieceFrame): number =>
    touchHitCaps
      ? compactHitRadius(
          frame.hitRadius * pieceScale,
          touchPxPerUnit,
          touchHitCaps[pieceId] ?? Infinity,
        ) / pieceScale
      : 0;
}
