// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { Unit } from '../../../../types/diplomacy';
import { PieceScaleContext, ZoomScaleContext } from '../../../MapPiece';
import { resolveMoveTargetPoint } from '../../utils/curveGeometry';
import type { OrderLayerContext } from './orderLayerContext';
import { useScaledOrders } from './useScaledOrders';

const BOARD = {
  arrowScale: 0.8,
  getUnitPoint: () => ({ x: 300, y: 600 }),
  getProvincePoint: () => ({ x: 150, y: 450 }),
  moveMidpointsByOrigin: { PAR: { x: 30, y: 60 } },
} as unknown as OrderLayerContext;

const at = (scale: number, zoomScale = 1) =>
  renderHook(() => useScaledOrders(BOARD), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <ZoomScaleContext.Provider value={zoomScale}>
        <PieceScaleContext.Provider value={scale}>
          {children}
        </PieceScaleContext.Provider>
      </ZoomScaleContext.Provider>
    ),
  }).result.current;

describe('useScaledOrders', () => {
  it('leaves the layer alone at the default size', () => {
    expect(at(1)).toEqual({ ctx: BOARD, transform: undefined });
  });

  it('scales orders by a third of the change in unit size', () => {
    expect(at(1.5).transform).toBe(`scale(${1 + 0.5 / 3})`);
    expect(at(0.7).ctx.orderScale).toBeCloseTo(0.9);
  });

  it('divides board points by the scale the layer is drawn at', () => {
    const { ctx } = at(1.3);
    const scale = ctx.orderScale as number;
    expect(scale).toBeCloseTo(1.1);
    expect(ctx.getUnitPoint({} as Unit).x * scale).toBeCloseTo(300);
    expect(ctx.getProvincePoint('PAR').y * scale).toBeCloseTo(450);
    expect(ctx.moveMidpointsByOrigin.PAR.x * scale).toBeCloseTo(30);
    expect(ctx.arrowScale * scale).toBeCloseTo(0.8);
    // Rings and ghosts still come out at the full unit size.
    expect((ctx.pieceFit as number) * scale).toBeCloseTo(1.3);
    expect(
      resolveMoveTargetPoint('europe_1901', 'BEL', 'HOL', { x: 0, y: 0 }, scale)
        .x * scale,
    ).toBeCloseTo(544);
  });

  it('applies the full zoomScale on top of the unit-size share', () => {
    const zoomScale = 3 ** -0.35;
    const baseUnit = 1.55;
    const { ctx, transform } = at(baseUnit * zoomScale, zoomScale);
    const expectedOrderScale = (1 + (baseUnit - 1) / 3) * zoomScale;
    expect(ctx.orderScale).toBeCloseTo(expectedOrderScale);
    expect(transform).toBe(`scale(${expectedOrderScale})`);
    expect(ctx.getUnitPoint({} as Unit).x * expectedOrderScale).toBeCloseTo(
      300,
    );
    expect(ctx.arrowScale * expectedOrderScale).toBeCloseTo(0.8);
    expect((ctx.pieceFit as number) * expectedOrderScale).toBeCloseTo(
      baseUnit * zoomScale,
    );
  });
});
