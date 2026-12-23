import { usePieceGradientId, WoodGradient } from '../pieceGradients';
import { BLOCK_INK } from '../themeMarks';
import { ARMY_BODY, ARMY_SHADOW } from './BlockPiece';

const WALNUT = '#4a3120';
const INLAY = '#b99a68';
const LIT = '#e0b83a';

/**
 * An open winter build slot in the 1901 theme: an army's block in bare walnut, before it is
 * painted, with a fine inlaid line and an ivory plus. Choosing a unit puts the painted piece
 * in its place. A waived one is faded, with no plus.
 */
export function WalnutSlot({
  scale,
  lit,
  waived,
}: {
  scale: number;
  lit: boolean;
  waived: boolean;
}) {
  const wood = `${usePieceGradientId()}-walnut`;
  return (
    <g
      transform={scale === 1 ? undefined : `scale(${scale})`}
      opacity={waived ? 0.55 : undefined}
      data-piece-body="walnut-slot"
    >
      <defs>
        <WoodGradient id={wood} />
      </defs>
      <path d={ARMY_SHADOW} fill="rgba(10, 6, 2, 0.55)" />
      <path
        d={ARMY_BODY}
        fill={WALNUT}
        stroke={lit ? LIT : INLAY}
        strokeWidth={lit ? 2.4 : 1.3}
      />
      <path d={ARMY_BODY} fill={`url(#${wood})`} />
      <rect
        x="-15"
        y="-8.5"
        width="30"
        height="17"
        rx="1"
        fill="none"
        stroke={INLAY}
        strokeOpacity="0.5"
        strokeWidth="0.8"
      />
      {!waived && (
        <path
          d="M-5 0H5M0 -5V5"
          stroke={lit ? LIT : BLOCK_INK}
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
    </g>
  );
}
