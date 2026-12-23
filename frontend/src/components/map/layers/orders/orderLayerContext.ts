import type {
  Order,
  ProvinceInfo,
  SimulationResult,
  Unit,
  ValidationIssue,
} from '../../../../types/diplomacy';
import type { Point } from '../../../../types/mapPack';
import type {
  BoardPieceStyle,
  BoardUnitMark,
} from '../../../../utils/themePieces';
import type { PieceGeometry } from '../../hooks/usePieceGeometry';

/** Everything the order arrows read from the map, handed down in one object. */
export interface OrderLayerContext {
  orders: Record<string, Order>;
  provinces: Record<string, ProvinceInfo>;
  /** Whose orders are drawn. */
  isUnitOrderVisible: (u: Unit) => boolean;
  issuesByUnit: Record<string, ValidationIssue[]>;
  supportCountByUnitId: Record<string, number>;
  moveMidpointsByOrigin: Record<string, Point>;
  getUnitPoint: PieceGeometry['getUnitPoint'];
  getProvincePoint: PieceGeometry['getProvincePoint'];
  /** How a piece standing in a province is drawn in the active style (for a move's ghost). */
  describePiece: PieceGeometry['describePiece'];
  pieceStyle: BoardPieceStyle;
  unitMark: BoardUnitMark;
  /** How far the active style pushes arrows off a piece. */
  arrowScale: number;
  /** Set by `useScaledOrders` when the layer is drawn scaled, so fixed points can follow. */
  orderScale?: number;
  /** Set with it: the scale for what is fitted to a piece, so it keeps the piece's size. */
  pieceFit?: number;
  /** Settled screen pixels per board unit, used to keep past-turn outcome labels legible. */
  pxPerUnit?: number;
  selectedUnitId: string | null;
  hoveredUnitId: string | null;
  historyView?: boolean;
  showSimulationOverlay: boolean;
  sandboxMode: boolean;
  simulationResult: SimulationResult | null;
}
