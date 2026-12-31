import { describe, expect, it } from 'vitest';
import { applyDrawnProvinceToDraft } from './applyDrawnProvince';
import { createEmptyScratchDraft } from './emptyTemplate';
import { parseMultiPolygonPath } from './polygonPaths';
import { reclipDraftToCoastline } from './reclipDraftToCoastline';
import type { StudioDraft } from './studioTypes';

const CROP = {
  bbox: { minLon: 0, minLat: 0, maxLon: 10, maxLat: 10 },
  resolution: '50m' as const,
  maxVertices: 3600,
  layers: [],
};

function rect(x0: number, y0: number, x1: number, y1: number) {
  return {
    outer: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
    holes: [],
  };
}

function makeDraft(): StudioDraft {
  const empty = createEmptyScratchDraft('reclip_test');
  return {
    ...empty,
    manifest: {
      ...empty.manifest,
      viewBox: { x: 0, y: 0, width: 800, height: 600 },
    },
    geometry: { ...empty.geometry, crop: CROP },
    lockedSilhouette: { landPolygons: [rect(200, 100, 600, 500)] },
  };
}

function xRange(draft: StudioDraft, id: string): [number, number] {
  const xs = parseMultiPolygonPath(draft.geometry.provinces[id].path)
    .flat()
    .map((p) => p.x);
  return [Math.min(...xs), Math.max(...xs)];
}

describe('reclipDraftToCoastline', () => {
  it('swaps in the new coastline and crop, and keeps an empty draft untouched otherwise', () => {
    const draft = makeDraft();
    const next = { landPolygons: [rect(250, 100, 600, 500)] };
    const nextCrop = { ...CROP, resolution: '10m' as const };
    const out = reclipDraftToCoastline(draft, next, nextCrop);
    expect(out.lockedSilhouette).toBe(next);
    expect(out.geometry.crop).toEqual(nextCrop);
    expect(out.geometry.provinces).toEqual({});
  });

  it('pulls a coastal province in where land recedes, and out where it grows', () => {
    const drawn = applyDrawnProvinceToDraft(
      makeDraft(),
      [
        { x: 100, y: 150 },
        { x: 400, y: 150 },
        { x: 400, y: 450 },
        { x: 100, y: 450 },
      ],
      { terrain: 'LAND' },
    );
    expect(drawn.ok).toBe(true);
    if (!drawn.ok) return;
    expect(xRange(drawn.draft, drawn.provinceId)[0]).toBeCloseTo(200, 1);

    const receded = reclipDraftToCoastline(
      drawn.draft,
      { landPolygons: [rect(260, 100, 600, 500)] },
      CROP,
    );
    const [recededMin, recededMax] = xRange(receded, drawn.provinceId);
    expect(recededMin).toBeCloseTo(260, 1);
    expect(recededMax).toBeCloseTo(400, 1);

    const grown = reclipDraftToCoastline(
      drawn.draft,
      { landPolygons: [rect(170, 100, 600, 500)] },
      CROP,
    );
    expect(xRange(grown, drawn.provinceId)[0]).toBeCloseTo(170, 1);
    // Inland edge stays put.
    expect(xRange(grown, drawn.provinceId)[1]).toBeCloseTo(400, 1);
  });

  it('keeps each province anchor inside its re-clipped shape', () => {
    const drawn = applyDrawnProvinceToDraft(
      makeDraft(),
      [
        { x: 200, y: 150 },
        { x: 300, y: 150 },
        { x: 300, y: 300 },
        { x: 200, y: 300 },
      ],
      { terrain: 'LAND' },
    );
    if (!drawn.ok) throw new Error(drawn.reason);
    const out = reclipDraftToCoastline(
      drawn.draft,
      { landPolygons: [rect(280, 100, 600, 500)] },
      CROP,
    );
    const [min, max] = xRange(out, drawn.provinceId);
    const anchor = out.nodePositions[drawn.provinceId];
    expect(anchor.x).toBeGreaterThanOrEqual(min);
    expect(anchor.x).toBeLessThanOrEqual(max);
  });
});
