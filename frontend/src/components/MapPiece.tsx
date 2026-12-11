import type { FlagDirection, Point } from '../types/mapPack';
import type { BoardPieceStyle, BoardUnitMark } from '../utils/themePieces';
import { DEFAULT_RIM, HOVER_RIM, OWN_RIM, SupplyStar } from './pieces/marks';
import type {
  PieceFrame,
  PieceUnitType,
  PieceVariant,
} from './pieces/pieceFrame';
import { getPieceStyleSpec } from './pieces/pieceStyleSpec';
import { BlockPiece } from './pieces/styles/BlockPiece';
import { BubblePiece } from './pieces/styles/BubblePiece';
import { DiscPiece } from './pieces/styles/DiscPiece';
import { FlagPiece } from './pieces/styles/FlagPiece';
import { PillPiece } from './pieces/styles/PillPiece';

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
  makePiecePill,
  type PieceBox,
  type PieceFrame,
  type PiecePill,
  type PieceUnitType,
  type PieceVariant,
  pieceCarriesStar,
} from './pieces/pieceFrame';
export {
  PieceScaleContext,
  pieceTransform,
  usePieceScale,
} from './pieces/pieceScale';
export {
  getPieceStyleSpec,
  PIECE_STYLE_SPECS,
  type PieceStyleSpec,
} from './pieces/pieceStyleSpec';
export { DEFAULT_RIM, HOVER_RIM, OWN_RIM, SupplyStar };

const SEATED_STAR_OFFSET: Point = { x: 11, y: 11 };
const SEATED_STAR_SCALE = 0.62;

interface MapPieceProps {
  style: BoardPieceStyle;
  mark: BoardUnitMark;
  unitType: PieceUnitType;
  color: string;
  variant?: PieceVariant;
  rim?: string;
  frame: PieceFrame;
  flagDirection?: FlagDirection;
  /** A flag's pole rises from the star when the province has one. */
  hasStar?: boolean;
  /** The star carried on the piece, in styles where it sits on the unit. */
  showStar?: boolean;
  starOwnerColor?: string;
}

/** One unit's body, for any style and mark. The map draws rings and badges around it. */
export function MapPiece({
  style,
  mark,
  unitType,
  color,
  variant = 'unit',
  rim = DEFAULT_RIM,
  frame,
  flagDirection = 1,
  hasStar = false,
  showStar = false,
  starOwnerColor,
}: MapPieceProps) {
  const spec = getPieceStyleSpec(style);
  // A theme's pieces draw its own marks, or the player's if they chose theirs instead.
  if (style === 'kriegsspiel' || style === 'bubble') {
    const Body = style === 'kriegsspiel' ? BlockPiece : BubblePiece;
    return (
      <Body
        unitType={unitType}
        mark={mark}
        color={color}
        rim={rim}
        variant={variant}
        scale={spec.discScale ?? 1}
      />
    );
  }
  if (frame.pill) {
    return (
      <PillPiece
        pill={frame.pill}
        mark={mark}
        unitType={unitType}
        color={color}
        rim={rim}
        starOwnerColor={starOwnerColor}
      />
    );
  }
  if (style === 'flags') {
    return (
      <FlagPiece
        mark={mark}
        unitType={unitType}
        color={color}
        rim={rim}
        direction={flagDirection}
        hasStar={hasStar}
      />
    );
  }
  return (
    <>
      <DiscPiece
        mark={mark}
        unitType={unitType}
        color={color}
        rim={rim}
        variant={variant}
        scale={spec.discScale ?? 1}
      />
      {spec.pieceCarriesStar && showStar && (
        <g
          transform={`translate(${SEATED_STAR_OFFSET.x}, ${SEATED_STAR_OFFSET.y})`}
        >
          <SupplyStar ownerColor={starOwnerColor} scale={SEATED_STAR_SCALE} />
        </g>
      )}
    </>
  );
}
