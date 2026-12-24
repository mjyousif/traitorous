import { describe, expect, it } from 'vitest';
import {
  computePolylabel,
  generateBordersFromGraph,
  moveSharedPolygonVertex,
  parsePolygonPath,
} from './polygonGenerator';
import { createAegeanStarterDraft } from './studioTemplates';

describe('polygonGenerator', () => {
  it('synthesizes polygons for every province including impassable terrain', () => {
    const draft = createAegeanStarterDraft();
    const result = generateBordersFromGraph(
      draft.nodes,
      draft.nodePositions,
      draft.style.provinces,
      draft.manifest.viewBox,
      { smoothing: 1, organicJitter: 0.1, seed: 42, autoPlaceAnchors: true },
    );

    const provIds = Object.keys(draft.nodes.provinces);
    expect(Object.keys(result.geometry.provinces).sort()).toEqual(
      provIds.sort(),
    );
    expect(result.geometry.impassableShapes).toHaveLength(1);
    expect(result.geometry.impassableShapes[0].id).toBe('impassable_OLY');
    for (const pid of provIds) {
      expect(
        parsePolygonPath(result.geometry.provinces[pid].path).length,
      ).toBeGreaterThanOrEqual(3);
      expect(result.provinceStyles[pid].unit).toHaveLength(2);
    }
  });

  it('supports dual, fractal, fantasy atlas, and classic border presets cleanly', () => {
    const draft = createAegeanStarterDraft();
    for (const style of ['dual', 'fractal', 'atlas', 'classic'] as const) {
      const result = generateBordersFromGraph(
        draft.nodes,
        draft.nodePositions,
        draft.style.provinces,
        draft.manifest.viewBox,
        {
          style,
          smoothing: 2,
          organicJitter: 0.18,
          coastRoughness: 0.6,
          inlandMeander: 0.35,
          curveSmoothing: 1,
          straightSeaLanes: true,
          seed: 19,
          autoPlaceAnchors: true,
        },
      );
      expect(Object.keys(result.geometry.provinces)).toHaveLength(14);
      const polyVerts = parsePolygonPath(result.geometry.provinces.ATH.path);
      if (style === 'classic') {
        expect(polyVerts.length).toBeLessThan(12);
      } else {
        expect(polyVerts.length).toBeGreaterThanOrEqual(12);
      }
    }
  });

  it('computes polylabel inside a square and moves shared vertices together', () => {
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

    const moved = moveSharedPolygonVertex(
      {
        provinces: {
          AAA: { path: 'M0,0 L50,0 L50,50 L0,50 Z' },
          BBB: { path: 'M50,0 L100,0 L100,50 L50,50 Z' },
        },
        impassableShapes: [],
      },
      { x: 50, y: 50 },
      { x: 60, y: 55 },
    );
    expect(moved.provinces.AAA.path).toContain('60,55');
    expect(moved.provinces.BBB.path).toContain('60,55');
  });

  it('preserves multi-polygon rings and holes when moving a shared vertex', () => {
    const moved = moveSharedPolygonVertex(
      {
        provinces: {
          ISL: {
            path: 'M0,0 L50,0 L50,50 L0,50 Z M100,0 L150,0 L150,50 L100,50 Z',
          },
        },
        impassableShapes: [],
      },
      { x: 50, y: 50 },
      { x: 60, y: 55 },
    );
    const subpathCount = (moved.provinces.ISL.path.match(/M/g) ?? []).length;
    expect(subpathCount).toBe(2);
    expect(moved.provinces.ISL.path).toContain('60,55');
    expect(moved.provinces.ISL.path).toContain('150,50');
  });
});
