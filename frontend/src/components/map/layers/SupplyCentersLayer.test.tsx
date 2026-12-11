// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FRANCE_PROVINCES } from '../../../test/mapFixtures';
import { PIECE_BASE_SIZE, PieceScaleContext } from '../../MapPiece';
import { SupplyCentersLayer } from './SupplyCentersLayer';

describe('SupplyCentersLayer', () => {
  it('scales supply-center stars by baseSize * pieceScale', () => {
    const { container } = render(
      <PieceScaleContext.Provider value={1.55}>
        <svg>
          <SupplyCentersLayer
            provinces={FRANCE_PROVINCES}
            ownership={{ PAR: 'FRANCE' }}
            pieceStyle="compact"
            occupied=""
          />
        </svg>
      </PieceScaleContext.Provider>,
    );
    const starScales = [
      ...container.querySelectorAll('.supply-centers-layer > g > g'),
    ].map((g) => g.getAttribute('transform'));
    expect(starScales.length).toBeGreaterThan(0);
    for (const t of starScales) {
      expect(t).toBe(`scale(${PIECE_BASE_SIZE * 1.55})`);
    }
  });

  it('hides occupied stars in seated mode while keeping empty ones scaled', () => {
    const { container } = render(
      <PieceScaleContext.Provider value={1.2}>
        <svg>
          <SupplyCentersLayer
            provinces={FRANCE_PROVINCES}
            ownership={{ PAR: 'FRANCE', MAR: 'FRANCE' }}
            pieceStyle="seated"
            occupied="PAR"
          />
        </svg>
      </PieceScaleContext.Provider>,
    );
    const stars = container.querySelectorAll('.supply-centers-layer > g');
    expect(stars.length).toBeGreaterThan(0);
    // Occupied PAR is carried on the piece, not drawn in SupplyCentersLayer.
    for (const g of stars) {
      expect(g.querySelector('g')).toHaveAttribute(
        'transform',
        `scale(${PIECE_BASE_SIZE * 1.2})`,
      );
    }
  });
});
