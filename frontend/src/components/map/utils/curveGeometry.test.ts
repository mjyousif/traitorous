import { describe, expect, it } from 'vitest';
import { resolveMoveTargetPoint } from './curveGeometry';

describe('resolveMoveTargetPoint', () => {
  it('aims BEL -> HOL under the second "l" of Holland on the built-in Europe map while leaving other moves unchanged (#309)', () => {
    expect(
      resolveMoveTargetPoint('europe_1901', 'BEL', 'HOL', { x: 546, y: 742 }),
    ).toEqual({ x: 544, y: 720 });
    expect(
      resolveMoveTargetPoint('europe_1901', 'KIE', 'HOL', { x: 546, y: 742 }),
    ).toEqual({ x: 546, y: 742 });
  });

  it('keeps the fixed point in the scaled space the layer draws in', () => {
    expect(
      resolveMoveTargetPoint('europe_1901', 'BEL', 'HOL', { x: 0, y: 0 }, 2),
    ).toEqual({ x: 272, y: 360 });
  });

  it("leaves BEL -> HOL on another map at that map's own Holland point", () => {
    expect(
      resolveMoveTargetPoint('custom_map', 'BEL', 'HOL', { x: 300, y: 410 }),
    ).toEqual({ x: 300, y: 410 });
    expect(
      resolveMoveTargetPoint(
        'europe_1901_copy_abc',
        'BEL',
        'HOL',
        { x: 300, y: 410 },
        2,
      ),
    ).toEqual({ x: 300, y: 410 });
  });
});
