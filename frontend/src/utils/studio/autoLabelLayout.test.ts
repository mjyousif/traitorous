import { describe, expect, it } from 'vitest';
import type { MapNamePlacement } from '../../types/mapPack';
import { autoLabelLayout } from './autoLabelLayout';

const placement = (x: number, y: number): MapNamePlacement => ({
  x,
  y,
  angle: 0,
  size: 8,
});

describe('autoLabelLayout', () => {
  it('keeps a wide territory horizontal', () => {
    expect(
      autoLabelLayout('M0,0 L100,0 L100,30 L0,30 Z', 'A', placement(50, 15))
        ?.angle,
    ).toBe(0);
  });

  it('uses the principal axis for a long diagonal territory', () => {
    expect(
      autoLabelLayout(
        'M0,30 L70,-40 L90,-20 L20,50 Z',
        'LONGWORD',
        placement(45, 5),
      )
        ?.angle,
    ).toBe(-45);
  });

  it('keeps a nearly square territory horizontal', () => {
    expect(
      autoLabelLayout('M0,0 L40,0 L40,39 L0,39 Z', 'A', placement(20, 19.5))
        ?.angle,
    ).toBe(0);
  });

  it('returns no layout when the geometry has unsupported commands', () => {
    expect(
      autoLabelLayout('M0,0 A10,10 0 0 1 20,20 Z', 'A', placement(10, 10)),
    ).toBeNull();
  });

  it('wraps a wide multi-word name when both lines fit inside the territory', () => {
    expect(
      autoLabelLayout(
        'M0,0 L40,0 L40,24 L0,24 Z',
        'ALPHA BETA',
        placement(20, 12),
      ),
    ).toMatchObject({
      x: 20,
      y: 12,
      size: 13,
      angle: 0,
      wrap: { after: 1, leading: 15.6 },
    });
  });
});
