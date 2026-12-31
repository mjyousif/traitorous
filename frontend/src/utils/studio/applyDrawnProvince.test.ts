import { describe, expect, it } from 'vitest';
import { applyDrawnProvinceToDraft } from './applyDrawnProvince';
import { createEmptyScratchDraft } from './emptyTemplate';
import { parseMultiPolygonPath } from './polygonPaths';
import type { StudioDraft } from './studioTypes';

function makeCoastDraft(): StudioDraft {
  const empty = createEmptyScratchDraft('coast_draw');
  return {
    ...empty,
    manifest: {
      ...empty.manifest,
      viewBox: { x: 0, y: 0, width: 800, height: 600 },
    },
    lockedSilhouette: {
      landPolygons: [
        {
          outer: [
            { x: 200, y: 100 },
            { x: 700, y: 100 },
            { x: 700, y: 500 },
            { x: 200, y: 500 },
          ],
          holes: [],
        },
      ],
    },
  };
}

describe('applyDrawnProvinceToDraft', () => {
  it('clips a drawn LAND loop to the locked coastline and rejects pure-water land loops', () => {
    const base = makeCoastDraft();

    // Pure-water loop in Draw Land fails cleanly without mutating
    const bad = applyDrawnProvinceToDraft(
      base,
      [
        { x: 20, y: 20 },
        { x: 150, y: 20 },
        { x: 150, y: 150 },
      ],
      { terrain: 'LAND' },
    );
    expect(bad.ok).toBe(false);

    // Loop extending from x=120 (water) across coastline x=200 to x=450 (land) clips cleanly to x>=200
    const res = applyDrawnProvinceToDraft(
      base,
      [
        { x: 120, y: 150 },
        { x: 450, y: 150 },
        { x: 450, y: 400 },
        { x: 120, y: 400 },
      ],
      { terrain: 'LAND' },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.provinceId).toBe('LAA');
    const rings = parseMultiPolygonPath(res.draft.geometry.provinces.LAA.path);
    expect(rings).toHaveLength(1);
    const xs = rings[0].map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(200, 1);
    expect(Math.max(...xs)).toBeCloseTo(450, 1);
  });

  it('fits flush against existing neighbors by default and carves into them in Carve mode', () => {
    const base = makeCoastDraft();
    const first = applyDrawnProvinceToDraft(
      base,
      [
        { x: 200, y: 100 },
        { x: 500, y: 100 },
        { x: 500, y: 400 },
        { x: 200, y: 400 },
      ],
      { terrain: 'LAND' },
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    // Overlapping loop [400..650] in Flush mode packs cleanly into [500..650] and connects LAA <-> LAB
    const secondFlush = applyDrawnProvinceToDraft(
      first.draft,
      [
        { x: 400, y: 100 },
        { x: 650, y: 100 },
        { x: 650, y: 400 },
        { x: 400, y: 400 },
      ],
      { terrain: 'LAND', overlapMode: 'flush' },
    );
    expect(secondFlush.ok).toBe(true);
    if (!secondFlush.ok) return;

    expect(secondFlush.provinceId).toBe('LAB');
    const labRings = parseMultiPolygonPath(
      secondFlush.draft.geometry.provinces.LAB.path,
    );
    expect(Math.min(...labRings[0].map((p) => p.x))).toBeCloseTo(500, 1);
    expect(secondFlush.draft.nodes.provinces.LAA.armyAdj).toContain('LAB');

    // Drawing completely inside LAA in Flush mode reports no unclaimed space
    const insideFlush = applyDrawnProvinceToDraft(
      secondFlush.draft,
      [
        { x: 250, y: 150 },
        { x: 450, y: 150 },
        { x: 450, y: 350 },
        { x: 250, y: 350 },
      ],
      { terrain: 'LAND', overlapMode: 'flush' },
    );
    expect(insideFlush.ok).toBe(false);

    // Same overlapping loop [350..500] in Carve mode splits LAA down to [200..350]
    const carved = applyDrawnProvinceToDraft(
      first.draft,
      [
        { x: 350, y: 100 },
        { x: 500, y: 100 },
        { x: 500, y: 400 },
        { x: 350, y: 400 },
      ],
      { terrain: 'LAND', overlapMode: 'carve' },
    );
    expect(carved.ok).toBe(true);
    if (!carved.ok) return;

    expect(carved.carvedIds).toEqual(['LAA']);
    const laaCarved = parseMultiPolygonPath(
      carved.draft.geometry.provinces.LAA.path,
    );
    expect(Math.max(...laaCarved[0].map((p) => p.x))).toBeCloseTo(350, 1);
    expect(carved.draft.nodes.provinces.LAA.armyAdj).toContain('LAB');
  });

  it('clips drawn SEA zones around land, promotes adjacent LAND to COAST, and links touching SEA zones', () => {
    const base = makeCoastDraft();
    const land = applyDrawnProvinceToDraft(
      base,
      [
        { x: 200, y: 100 },
        { x: 450, y: 100 },
        { x: 450, y: 450 },
        { x: 200, y: 450 },
      ],
      { terrain: 'LAND' },
    );
    expect(land.ok).toBe(true);
    if (!land.ok) return;
    expect(land.draft.nodes.provinces.LAA.type).toBe('LAND');

    // Draw first sea zone overlapping coast x=200
    const sea1 = applyDrawnProvinceToDraft(
      land.draft,
      [
        { x: 0, y: 80 },
        { x: 240, y: 80 },
        { x: 240, y: 300 },
        { x: 0, y: 300 },
      ],
      { terrain: 'SEA' },
    );
    expect(sea1.ok).toBe(true);
    if (!sea1.ok) return;

    expect(sea1.provinceId).toBe('SAA');
    expect(sea1.draft.nodes.provinces.LAA.type).toBe('COAST');
    expect(sea1.draft.nodes.provinces.LAA.fleetAdj['']).toContain('SAA');

    // Draw second adjacent sea zone below SAA
    const sea2 = applyDrawnProvinceToDraft(
      sea1.draft,
      [
        { x: 0, y: 300 },
        { x: 240, y: 300 },
        { x: 240, y: 520 },
        { x: 0, y: 520 },
      ],
      { terrain: 'SEA' },
    );
    expect(sea2.ok).toBe(true);
    if (!sea2.ok) return;

    expect(sea2.provinceId).toBe('SAB');
    expect(sea2.draft.nodes.provinces.SAA.fleetAdj['']).toContain('SAB');
  });
});
