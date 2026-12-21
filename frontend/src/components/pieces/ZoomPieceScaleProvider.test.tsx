// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { usePieceScale, useZoomScale } from './pieceScale';
import {
  useMapZoomReport,
  ZoomPieceScaleProvider,
} from './ZoomPieceScaleProvider';

function setup(unitSize = 155) {
  return renderHook(
    () => ({
      pieceScale: usePieceScale(),
      zoomScale: useZoomScale(),
      reportZoom: useMapZoomReport(),
    }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ZoomPieceScaleProvider unitSize={unitSize}>
          {children}
        </ZoomPieceScaleProvider>
      ),
    },
  );
}

describe('ZoomPieceScaleProvider', () => {
  it('starts at zoomScale 1 and clamps zoomed-out reports to 100%', () => {
    const { result } = setup(155);
    expect(result.current.zoomScale).toBe(1);
    expect(result.current.pieceScale).toBeCloseTo(1.55);

    act(() => result.current.reportZoom?.(75));
    expect(result.current.zoomScale).toBe(1);
    expect(result.current.pieceScale).toBeCloseTo(1.55);
  });

  it('applies damped zoom scaling above 100% and multiplies by unitSize', () => {
    const { result } = setup(155);

    act(() => result.current.reportZoom?.(300));
    const expectedZoomScale = 3 ** -0.35;
    expect(result.current.zoomScale).toBeCloseTo(expectedZoomScale);
    expect(result.current.pieceScale).toBeCloseTo(1.55 * expectedZoomScale);

    act(() => result.current.reportZoom?.(80));
    expect(result.current.zoomScale).toBe(1);
    expect(result.current.pieceScale).toBeCloseTo(1.55);
  });
});
