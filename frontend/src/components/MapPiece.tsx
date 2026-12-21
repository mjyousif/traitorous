import type { BoardPieceStyle, BoardUnitMark } from '../utils/themePieces';
import { DEFAULT_RIM, HOVER_RIM, OWN_RIM, SupplyStar } from './pieces/marks';
import type { PieceUnitType, PieceVariant } from './pieces/pieceFrame';
import { getPieceStyleSpec } from './pieces/pieceStyleSpec';
import { BlockPiece } from './pieces/styles/BlockPiece';
import { BubblePiece } from './pieces/styles/BubblePiece';
import { DiscPiece } from './pieces/styles/DiscPiece';

export {
  liftTransform,
  PIECE_LIFT_FILTER_ID,
  PieceLift,
  PieceLiftFilter,
  type PieceLiftState,
  pieceRim,
} from './pieces/PieceLift';
// Everything a piece is made of lives in `pieces/`. This is the one entry point the map, the
// order arrows and the display settings import from.
export {
  PieceHitArea,
  PieceHoldOutline,
  PieceOutline,
} from './pieces/PieceOutlines';
export { pieceFootprint } from './pieces/pieceFootprint';
export {
  getPieceArrowScale,
  getPieceFrame,
  type PieceBox,
  type PieceFrame,
  type PieceUnitType,
  type PieceVariant,
} from './pieces/pieceFrame';
export {
  computeDampedZoomScale,
  PieceScaleContext,
  pieceTransform,
  usePieceScale,
  useZoomScale,
  ZoomScaleContext,
} from './pieces/pieceScale';
export {
  getPieceStyleSpec,
  PIECE_BASE_SIZE,
  PIECE_STYLE_SPECS,
  type PieceBody,
  type PieceStyleSpec,
} from './pieces/pieceStyleSpec';
export { DEFAULT_RIM, HOVER_RIM, OWN_RIM, SupplyStar };

interface MapPieceProps {
  style: BoardPieceStyle;
  mark: BoardUnitMark;
  unitType: PieceUnitType;
  color: string;
  variant?: PieceVariant;
  rim?: string;
}

/** One unit's body, for any style and mark. The map draws rings and badges around it. */
export function MapPiece({
  style,
  mark,
  unitType,
  color,
  variant = 'unit',
  rim = DEFAULT_RIM,
}: MapPieceProps) {
  const spec = getPieceStyleSpec(style);
  if (spec.body === 'block' || spec.body === 'bubble') {
    const Body = spec.body === 'block' ? BlockPiece : BubblePiece;
    return (
      <Body
        unitType={unitType}
        mark={mark}
        color={color}
        rim={rim}
        variant={variant}
        scale={spec.baseSize}
      />
    );
  }
  return (
    <DiscPiece
      mark={mark}
      unitType={unitType}
      color={color}
      rim={rim}
      variant={variant}
      scale={spec.baseSize}
    />
  );
}
