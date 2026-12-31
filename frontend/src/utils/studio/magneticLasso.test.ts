import { describe, expect, it } from 'vitest';
import { createEmptyScratchDraft } from './emptyTemplate';
import {
  buildMagneticGraph,
  flattenMagneticSegments,
  snapMagneticPoint,
  traceMagneticSegment,
} from './magneticLasso';
import type { StudioDraft } from './studioTypes';

function makeMagneticTestDraft(): StudioDraft {
  const empty = createEmptyScratchDraft('mag_test');
  return {
    ...empty,
    lockedSilhouette: {
      landPolygons: [
        {
          outer: [
            { x: 100, y: 100 },
            { x: 600, y: 100 },
            { x: 600, y: 500 },
            { x: 100, y: 500 },
          ],
          holes: [],
        },
      ],
      // A curved river bending up to y = 210 between x = 200 and x = 400
      riverLines: [
        [
          { x: 200, y: 260 },
          { x: 250, y: 225 },
          { x: 300, y: 210 },
          { x: 350, y: 225 },
          { x: 400, y: 260 },
        ],
      ],
      borderLines: [],
      admin1Lines: [],
    },
  };
}

describe('magneticLasso', () => {
  it('snaps cursor points to nearby coastlines and rivers, and honors straight mode & closeTarget', () => {
    const draft = makeMagneticTestDraft();
    const graph = buildMagneticGraph(draft);

    // Near top coastline y = 100
    const coastSnap = snapMagneticPoint(
      graph,
      { x: 250, y: 108 },
      { snapRadius: 16 },
    );
    expect(coastSnap.snapped).toBe(true);
    expect(coastSnap.kind).toBe('coastline');
    expect(coastSnap.point.y).toBeCloseTo(100, 0);

    // Straight mode bypasses magnetic snapping
    const straightSnap = snapMagneticPoint(
      graph,
      { x: 250, y: 108 },
      { snapRadius: 16, straight: true },
    );
    expect(straightSnap.snapped).toBe(false);
    expect(straightSnap.point).toEqual({ x: 250, y: 108 });

    // Closing loop takes priority within closeRadius
    const closeSnap = snapMagneticPoint(
      graph,
      { x: 105, y: 104 },
      {
        snapRadius: 16,
        closeTarget: { x: 100, y: 100 },
        closeRadius: 14,
      },
    );
    expect(closeSnap.closingLoop).toBe(true);
    expect(closeSnap.point).toEqual({ x: 100, y: 100 });
  });

  it('routes along a curved river between two anchor points instead of cutting straight across', () => {
    const draft = makeMagneticTestDraft();
    const graph = buildMagneticGraph(draft);

    const seg = traceMagneticSegment(
      graph,
      { x: 200, y: 260 },
      { x: 400, y: 260 },
    );
    expect(seg.length).toBeGreaterThan(3);
    // Midpoint follows the river bend up near y = 210 instead of staying at y = 260
    const minY = Math.min(...seg.map((p) => p.y));
    expect(minY).toBeLessThan(220);

    // Straight mode forces a direct 2-point line
    const direct = traceMagneticSegment(
      graph,
      { x: 200, y: 260 },
      { x: 400, y: 260 },
      { straight: true },
    );
    expect(direct).toEqual([
      { x: 200, y: 260 },
      { x: 400, y: 260 },
    ]);
  });

  it('stops snapping and routing along rivers when the rivers guide is disabled', () => {
    const draft = makeMagneticTestDraft();
    const graphNoRivers = buildMagneticGraph(draft, {
      underlays: { rivers: false },
    });

    const seg = traceMagneticSegment(
      graphNoRivers,
      { x: 200, y: 260 },
      { x: 400, y: 260 },
    );
    expect(seg).toEqual([
      { x: 200, y: 260 },
      { x: 400, y: 260 },
    ]);
  });

  it('flattens contiguous segments without duplicating join or closing vertices', () => {
    const ring = flattenMagneticSegments([
      [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
      ],
      [
        { x: 200, y: 100 },
        { x: 200, y: 200 },
      ],
      [
        { x: 200, y: 200 },
        { x: 100, y: 100 },
      ],
    ]);
    expect(ring).toEqual([
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 200 },
    ]);
  });
});
