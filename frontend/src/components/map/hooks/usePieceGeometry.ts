import { useCallback, useMemo } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power, ProvinceInfo, Unit } from '../../../types/diplomacy';
import type { MapLayout, Point } from '../../../types/mapPack';
import { centreOf } from '../../../utils/mapCameraHelpers';
import type { BoardPieceStyle } from '../../../utils/themePieces';
import {
  getPieceArrowScale,
  getPieceFrame,
  type PieceFrame,
  usePieceScale,
} from '../../MapPiece';

export interface UsePieceGeometryOptions {
  units: Unit[];
  provinces: Record<string, ProvinceInfo>;
  pieceStyle: BoardPieceStyle;
  activePower: Power;
  /** The winter's builds; null outside an adjustment phase. */
  builds?: Record<Power, { count: number; homes: string[] }> | null;
  /** Units dislodged by the current past-turn resolution (not yet marked `is_dislodged` in `units`). */
  dislodgedIds?: ReadonlySet<string>;
}

export interface PieceGeometry {
  unitsByProv: Record<string, Unit>;
  dislodgedByProv: Record<string, Unit>;
  unitsById: Record<string, Unit>;
  /** Where each province's piece, star and name sit in the active style. */
  layout: MapLayout;
  /** How far the active style pushes arrows off a piece, at the player's unit size. */
  arrowScale: number;
  getProvincePoint: (provCode: string, coast?: string | null) => Point;
  /** How a piece standing in this province is drawn in the active style. */
  describePiece: (
    province?: string,
    coast?: string | null,
    showStar?: boolean,
  ) => { frame: PieceFrame };
  /** A unit's point, stepped aside if it was dislodged by a unit now in its province. */
  getUnitPoint: (unit: Unit) => Point;
  /** Where a phone's camera starts: the home centres to build in, or else the player's units. */
  startPoint: Point | null;
}

/** Where pieces stand on the board and how they are drawn, in the player's piece style. */
export function usePieceGeometry({
  units,
  pieceStyle,
  activePower,
  builds = null,
  dislodgedIds,
}: UsePieceGeometryOptions): PieceGeometry {
  const { unitsByProv, dislodgedByProv, unitsById } = useMemo(() => {
    const byProv: Record<string, Unit> = {};
    const dislodged: Record<string, Unit> = {};
    const byId: Record<string, Unit> = {};
    for (const u of units) {
      if (u.is_dislodged) {
        dislodged[u.province] = u;
      } else {
        byProv[u.province] = u;
      }
      byId[u.id] = u;
    }
    return {
      unitsByProv: byProv,
      dislodgedByProv: dislodged,
      unitsById: byId,
    };
  }, [units]);

  const { layout, provinceGeometry, centerX, centerY } = useMapPack();
  const pieceScale = usePieceScale();
  const arrowScale = getPieceArrowScale(pieceStyle) * pieceScale;

  const getProvincePoint = useCallback(
    (provCode: string, coast?: string | null): Point => {
      const geom = provinceGeometry[provCode];
      if (!geom) return { x: centerX, y: centerY };
      if (coast && geom.coastPositions && geom.coastPositions[coast]) {
        return geom.coastPositions[coast];
      }
      return layout[provCode]?.unit ?? geom.unitPos;
    },
    [layout, provinceGeometry, centerX, centerY],
  );

  /** How a piece standing in this province is drawn in the active style. */
  const describePiece = useCallback(
    () => ({
      frame: getPieceFrame(pieceStyle),
    }),
    [pieceStyle],
  );

  const getUnitPoint = useCallback(
    (unit: Unit): Point => {
      const basePt = getProvincePoint(unit.province, unit.coast);
      const steppedAside =
        (unit.is_dislodged && Boolean(unitsByProv[unit.province])) ||
        Boolean(dislodgedIds?.has(unit.id));
      if (steppedAside) {
        const customDislodged = layout[unit.province]?.dislodged;
        if (customDislodged) {
          return customDislodged;
        }
        const { dislodgeOffset } = describePiece().frame;
        return {
          x: basePt.x + dislodgeOffset.x * pieceScale,
          y: basePt.y + dislodgeOffset.y * pieceScale,
        };
      }
      return basePt;
    },
    [
      unitsByProv,
      dislodgedIds,
      getProvincePoint,
      describePiece,
      layout,
      pieceScale,
    ],
  );

  const startPoint = useMemo((): Point | null => {
    const slots = builds?.[activePower];
    if (slots && slots.count > 0 && slots.homes.length > 0) {
      return centreOf(slots.homes.map((home) => getProvincePoint(home)));
    }
    const own = units.filter((u) => u.power === activePower && !u.is_dislodged);
    return centreOf(own.map((u) => getUnitPoint(u)));
  }, [units, activePower, builds, getUnitPoint, getProvincePoint]);

  return {
    unitsByProv,
    dislodgedByProv,
    unitsById,
    layout,
    arrowScale,
    getProvincePoint,
    describePiece,
    getUnitPoint,
    startPoint,
  };
}
