import { mixHex } from '../../../utils/mixHex';
import type { BoardUnitMark } from '../../../utils/themePieces';
import { DEFAULT_RIM, UnitMarkGlyph } from '../marks';
import type { PieceUnitType, PieceVariant } from '../pieceFrame';
import { SolidBlock } from '../SolidBlock';
import { BLOCK_INK, Dreadnought, FieldGun } from '../themeMarks';

/** Block paint is deeper than the flat colour a power has elsewhere, so it sits in the land. */
export const blockPaint = (color: string) => mixHex(color, '#201208', 0.16);

/**
 * The 1901 theme's piece: a painted wooden Kriegsspiel block (`SolidBlock`), square-ish for an
 * army and bow-ended for a fleet, its mark inked in ivory: its own field gun and dreadnought, or
 * the player's marks when they choose them over the theme's.
 */
export function BlockPiece({
  unitType,
  mark,
  color,
  rim,
  variant,
  scale,
}: {
  unitType: PieceUnitType;
  mark: BoardUnitMark;
  color: string;
  rim: string;
  variant: PieceVariant;
  scale: number;
}) {
  const isArmy = unitType === 'A';
  const paint = blockPaint(color);
  const ownMark = mark === 'kriegsspiel';
  const shade = mixHex(paint, '#0c0501', 0.6);
  return (
    <g
      transform={scale === 1 ? undefined : `scale(${scale})`}
      data-piece-body="block"
    >
      <SolidBlock
        unitType={unitType}
        paint={paint}
        frame={rim === DEFAULT_RIM ? null : rim}
        inlay={BLOCK_INK}
        shadow={variant === 'unit'}
      >
        {ownMark ? (
          <g
            transform={
              isArmy ? 'scale(0.82)' : 'translate(-1.5, 0) scale(0.72)'
            }
          >
            <g transform="translate(0.6, 0.9)">
              {isArmy ? (
                <FieldGun cut={shade} ink={shade} />
              ) : (
                <Dreadnought cut={shade} ink={shade} />
              )}
            </g>
            {isArmy ? <FieldGun cut={paint} /> : <Dreadnought cut={paint} />}
          </g>
        ) : (
          // The fleet's block is shallower than the army's, so its mark is drawn smaller.
          <g
            transform={
              isArmy ? 'scale(0.82)' : 'translate(-1.5, 0) scale(0.66)'
            }
          >
            <UnitMarkGlyph
              unitType={unitType}
              mark={mark}
              color={paint}
              ink={BLOCK_INK}
            />
          </g>
        )}
        {variant === 'build' && (
          <BuildPlus x={isArmy ? 14 : 9} y={isArmy ? -8 : -5} />
        )}
      </SolidBlock>
    </g>
  );
}

/** The small ivory plus a planned build wears in its corner. */
function BuildPlus({ x, y }: { x: number; y: number }) {
  return (
    <path
      d={`M${x - 3} ${y}H${x + 3}M${x} ${y - 3}V${y + 3}`}
      stroke={BLOCK_INK}
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  );
}
