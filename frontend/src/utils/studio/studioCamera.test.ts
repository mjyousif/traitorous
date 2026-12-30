import { describe, expect, it } from 'vitest';
import {
  applyCropHandleDrag,
  computeViewBox,
  zoomCameraTowardPoint,
} from './studioCamera';

const WORLD_VB = { x: -180, y: -90, width: 360, height: 180 };

describe('studioCamera', () => {
  it('keeps the SVG point under the cursor fixed when zooming in and out', () => {
    const start = { zoom: 1, pan: { x: 0, y: 0 } };
    const focal = { x: 30, y: -42 };
    const curView = computeViewBox(WORLD_VB, start);
    const fxBefore = (focal.x - curView.x) / curView.width;
    const fyBefore = (focal.y - curView.y) / curView.height;

    const zoomedIn = zoomCameraTowardPoint(WORLD_VB, start, 3, focal);
    const inView = computeViewBox(WORLD_VB, zoomedIn);
    expect((focal.x - inView.x) / inView.width).toBeCloseTo(fxBefore, 6);
    expect((focal.y - inView.y) / inView.height).toBeCloseTo(fyBefore, 6);

    const zoomedOut = zoomCameraTowardPoint(WORLD_VB, zoomedIn, 1.5, focal);
    const outView = computeViewBox(WORLD_VB, zoomedOut);
    expect((focal.x - outView.x) / outView.width).toBeCloseTo(fxBefore, 6);
    expect((focal.y - outView.y) / outView.height).toBeCloseTo(fyBefore, 6);
  });

  it('moves the crop box while preserving size and clamping to world bounds', () => {
    const start = { minLon: -10, maxLon: 40, minLat: 30, maxLat: 48 };
    const moved = applyCropHandleDrag(start, 'move', 200, 100);
    expect(moved).toEqual({
      minLon: 130,
      maxLon: 180,
      minLat: 67,
      maxLat: 85,
    });
  });

  it('resizes corners and edges while enforcing the 1-degree minimum span', () => {
    const start = { minLon: 10, maxLon: 20, minLat: 30, maxLat: 40 };
    expect(applyCropHandleDrag(start, 'nw', -5, 5)).toEqual({
      minLon: 5,
      maxLon: 20,
      minLat: 30,
      maxLat: 45,
    });
    expect(applyCropHandleDrag(start, 'se', -50, 50)).toEqual({
      minLon: 10,
      maxLon: 11,
      minLat: 39,
      maxLat: 40,
    });
  });
});
