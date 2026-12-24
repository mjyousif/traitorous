import { useOptionalMapPack } from '../../../map/mapPackStore';
import type { BoardUnitMark } from '../../../utils/themePieces';
import { DEFAULT_RIM, UnitMarkGlyph } from '../marks';
import type { PieceUnitType, PieceVariant } from '../pieceFrame';
import { usePieceGradientId, WoodGradient } from '../pieceGradients';
import { BLOCK_INK, Dreadnought, FieldGun } from '../themeMarks';

/**
 * The 1901 theme's piece: a painted wooden Kriegsspiel block, square-ish for an army and
 * bow-ended for a fleet, its mark inked in ivory: its own field gun and dreadnought, or the
 * player's marks when they choose them over the theme's. The light on the wood is a gradient of the
 * block's own (`pieceGradients.tsx`).
 */

/** An army's block, centred on the unit point. */
export const ARMY_BLOCK = { x0: -19, y0: -12.5, x1: 19, y1: 12.5 };
/** A fleet's block: square at the stern, pointed at the bow (right). */
export const FLEET_BLOCK = { x0: -23, y0: -9.5, x1: 23, y1: 9.5, bowStart: 14 };

export const ARMY_BODY =
  'M-17 -12.5H17Q19 -12.5 19 -10.5V10.5Q19 12.5 17 12.5H-17Q-19 12.5 -19 10.5V-10.5Q-19 -12.5 -17 -12.5Z';
export const ARMY_SHADOW =
  'M-15 -9.5H19Q21 -9.5 21 -7.5V13.5Q21 15.5 19 15.5H-15Q-17 15.5 -17 13.5V-7.5Q-17 -9.5 -15 -9.5Z';

const FLEET_BODY = 'M-23 -9.5H14L23 0L14 9.5H-23Z';
const FLEET_SHADOW = 'M-21 -6.5H16L25 3L16 12.5H-21Z';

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
  const body = isArmy ? ARMY_BODY : FLEET_BODY;
  // An ivory edge, or the rim's colour, thicker, when the block is yours or picked.
  const plain = rim === DEFAULT_RIM;
  const wood = `${usePieceGradientId()}-wood`;
  const edge = useOptionalMapPack()?.style.theme.pieceEdge;
  const rimWidth = plain ? 1.3 : 2.4;
  return (
    <g
      transform={scale === 1 ? undefined : `scale(${scale})`}
      data-piece-body="block"
    >
      <defs>
        <WoodGradient id={wood} />
      </defs>
      {variant === 'unit' && (
        <path
          d={isArmy ? ARMY_SHADOW : FLEET_SHADOW}
          fill="rgba(10, 6, 2, 0.55)"
        />
      )}
      {edge && (
        <path
          d={body}
          fill="none"
          stroke={edge}
          strokeWidth={rimWidth + 2.2}
          strokeLinejoin="round"
        />
      )}
      <path
        d={body}
        fill={color}
        stroke={plain ? BLOCK_INK : rim}
        strokeOpacity={plain ? 0.85 : 1}
        strokeWidth={rimWidth}
        strokeLinejoin="round"
      />
      <path d={body} fill={`url(#${wood})`} />
      {mark !== 'kriegsspiel' ? (
        // The fleet's block is shallower than the army's, so its mark is drawn smaller.
        <g
          transform={isArmy ? 'scale(0.82)' : 'translate(-1.5, 0) scale(0.66)'}
        >
          <UnitMarkGlyph
            unitType={unitType}
            mark={mark}
            color={color}
            ink={BLOCK_INK}
          />
        </g>
      ) : isArmy ? (
        <g transform="scale(0.82)">
          <FieldGun cut={color} />
        </g>
      ) : (
        <g transform="translate(-1.5, 0) scale(0.72)">
          <Dreadnought cut={color} />
        </g>
      )}
      {variant === 'build' && (
        <BuildPlus x={isArmy ? 14 : 9} y={isArmy ? -8 : -5} />
      )}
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
