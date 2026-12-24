import { describe, expect, it } from 'vitest';
import { computePolylabel, parseMultiPolygonPath } from './polygonPaths';

describe('polygonPaths', () => {
  it('puts the label point inside the polygon', () => {
    const pt = computePolylabel([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ]);
    expect(pt.x).toBeGreaterThan(20);
    expect(pt.x).toBeLessThan(80);
    expect(pt.y).toBeGreaterThan(20);
    expect(pt.y).toBeLessThan(80);
  });

  it('reads every ring of a path', () => {
    const rings = parseMultiPolygonPath(
      'M0,0 L50,0 L50,50 L0,50 Z M100,0 L150,0 L150,50 L100,50 Z',
    );
    expect(rings).toHaveLength(2);
    expect(rings[1][2]).toEqual({ x: 150, y: 50 });
  });
});
