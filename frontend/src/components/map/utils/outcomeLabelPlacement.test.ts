import { describe, expect, it } from 'vitest';
import {
  type LabelRequest,
  labelBox,
  type MapBox,
  placeOutcomeLabels,
} from './outcomeLabelPlacement';

const overlaps = (a: MapBox, b: MapBox) =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

const request = (key: string, x: number, y: number): LabelRequest => ({
  key,
  anchor: { x, y },
  direction: { x: 1, y: 0 },
  width: 60,
  height: 20,
});

const boxOf = (req: LabelRequest, at: { x: number; y: number }) =>
  labelBox(at, req.width, req.height);

describe('placeOutcomeLabels', () => {
  it('keeps a free label on its anchor', () => {
    const req = request('a', 100, 100);
    expect(placeOutcomeLabels([req], []).get('a')).toEqual({ x: 100, y: 100 });
  });

  it('steps a label off a piece that covers its anchor', () => {
    const req = request('a', 100, 100);
    const piece = { x0: 82, y0: 82, x1: 118, y1: 118 };
    const at = placeOutcomeLabels([req], [piece]).get('a')!;
    expect(overlaps(boxOf(req, at), piece)).toBe(false);
    // Across the order first, upward when the order runs sideways.
    expect(at.x).toBe(100);
    expect(at.y).toBeLessThan(100);
  });

  it('separates two labels that want the same spot', () => {
    const a = request('a', 100, 100);
    const b = request('b', 104, 102);
    const spots = placeOutcomeLabels([a, b], []);
    expect(overlaps(boxOf(a, spots.get('a')!), boxOf(b, spots.get('b')!))).toBe(
      false,
    );
  });

  it('lays out the same way whatever order the labels come in', () => {
    const reqs = [
      request('b', 104, 102),
      request('a', 100, 100),
      request('c', 98, 96),
    ];
    const piece = { x0: 90, y0: 60, x1: 130, y1: 90 };
    const one = placeOutcomeLabels(reqs, [piece]);
    const two = placeOutcomeLabels([...reqs].reverse(), [piece]);
    expect([...two.entries()].sort()).toEqual([...one.entries()].sort());
  });

  it('takes the least crowded spot when none is free', () => {
    const req = request('a', 100, 100);
    // A wall over every candidate but one corner of the bottom step.
    const wall = { x0: -1000, y0: -1000, x1: 1000, y1: 140 };
    const at = placeOutcomeLabels([req], [wall]).get('a')!;
    expect(at.y).toBeGreaterThan(100);
  });
});
