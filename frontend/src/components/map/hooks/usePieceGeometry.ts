import { useCallback, useMemo } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power, ProvinceInfo, Unit } from '../../../types/diplomacy';
import type { MapLayout, Point } from '../../../types/mapPack';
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
  /** Where a phone's camera starts: the middle of the player's own units, if they have any. */
  ownUnitsCentre: Point | null;
  /** Provinces a unit stands in, sorted and joined, so the static layers can skip re-rendering. */
  occupiedProvinces: string;
}

/** Where pieces stand on the board and how they are drawn, in the player's piece style. */
export function usePieceGeometry({
  units,
  pieceStyle,
  activePower,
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
      if (unit.is_dislodged && unitsByProv[unit.province]) {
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
    [unitsByProv, getProvincePoint, describePiece, layout, pieceScale],
  );

  // Where a phone's camera starts: the middle of the player's own units, if they have any.
  const ownUnitsCentre = useMemo((): Point | null => {
    const own = units.filter((u) => u.power === activePower && !u.is_dislodged);
    if (own.length === 0) return null;
    const pts = own.map((u) => getUnitPoint(u));
    return {
      x: pts.reduce((sum, p) => sum + p.x, 0) / pts.length,
      y: pts.reduce((sum, p) => sum + p.y, 0) / pts.length,
    };
  }, [units, activePower, getUnitPoint]);

  // Provinces whose star a unit is standing on, as a string so the static layers can skip re-rendering
  const occupiedProvinces = Object.keys({
    ...unitsByProv,
    ...dislodgedByProv,
  })
    .sort()
    .join(',');

  return {
    unitsByProv,
    dislodgedByProv,
    unitsById,
    layout,
    arrowScale,
    getProvincePoint,
    describePiece,
    getUnitPoint,
    ownUnitsCentre,
    occupiedProvinces,
  };
}
