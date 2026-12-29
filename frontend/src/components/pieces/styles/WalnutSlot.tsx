import { SolidBlock } from '../SolidBlock';
import { BLOCK_INK } from '../themeMarks';

const WALNUT = '#4a3120';
const INLAY = '#d9b97e';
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
  return (
    <g
      transform={scale === 1 ? undefined : `scale(${scale})`}
      opacity={waived ? 0.55 : undefined}
      data-piece-body="walnut-slot"
    >
      <SolidBlock
        unitType="A"
        paint={WALNUT}
        frame={lit ? LIT : null}
        inlay={INLAY}
      >
        {!waived && (
          <path
            d="M-5 0H5M0 -5V5"
            stroke={lit ? LIT : BLOCK_INK}
            strokeWidth="2"
            strokeLinecap="round"
          />
        )}
      </SolidBlock>
    </g>
  );
}
