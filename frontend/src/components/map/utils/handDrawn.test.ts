import { describe, expect, it } from 'vitest';
import { wobblePath } from './handDrawn';

const points = (d: string) =>
  [...d.matchAll(/(-?\d+\.?\d*),(-?\d+\.?\d*)/g)].map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
  }));

describe('wobblePath', () => {
  const curve = 'M 100.0,100.0 Q 200.0,40.0 300.0,100.0';
  const line = 'M 0,0 L 240,0';

  it('leaves a path alone when there is no wobble', () => {
    expect(wobblePath(curve, 0, 'A-PAR')).toBe(curve);
  });

  it('leaves a path it cannot read alone', () => {
    const arc = 'M 0,0 A 10 10 0 0 1 20,20';
    expect(wobblePath(arc, 2, 'A-PAR')).toBe(arc);
  });

  it('keeps both ends where they were, so heads and rings still meet the line', () => {
    const pts = points(wobblePath(curve, 2, 'A-PAR'));
    expect(pts[0]).toEqual({ x: 100, y: 100 });
    expect(pts[pts.length - 1]).toEqual({ x: 300, y: 100 });
  });

  it('wobbles a straight line sideways by no more than the amplitude', () => {
    const pts = points(wobblePath(line, 1.5, 'F-ENG'));
    expect(pts.length).toBeGreaterThan(10);
    const offsets = pts.map((p) => Math.abs(p.y));
    expect(Math.max(...offsets)).toBeLessThanOrEqual(1.5 + 0.05);
    expect(Math.max(...offsets)).toBeGreaterThan(0.3);
  });

  it('draws the same order the same way every time, and different orders differently', () => {
    expect(wobblePath(line, 2, 'A-PAR')).toBe(wobblePath(line, 2, 'A-PAR'));
    expect(wobblePath(line, 2, 'A-PAR')).not.toBe(wobblePath(line, 2, 'A-BUR'));
  });

  it('follows a chain of straight legs through its corner', () => {
    const pts = points(wobblePath('M 0,0 L 100,0 L 100,100', 1, 'F-NTH'));
    expect(
      pts.some((p) => Math.abs(p.x - 100) < 1.1 && Math.abs(p.y) < 1.1),
    ).toBe(true);
    expect(pts[pts.length - 1]).toEqual({ x: 100, y: 100 });
  });
});
