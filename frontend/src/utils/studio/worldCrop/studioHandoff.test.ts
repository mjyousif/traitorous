import { describe, expect, it } from 'vitest';
import { regenerateDraftBorders } from '../borderPipeline';
import { removeProvinceFromDraft } from '../studioDraftMutations';
import { DEFAULT_BORDER_OPTIONS } from '../studioTypes';
import { buildCropSource } from './cropSource';
import { buildCroppedSilhouette } from './silhouetteGeometry';
import { buildStudioHandoffDraft, toProvinceId } from './studioHandoff';
import type { GeoJsonFeatureCollection } from './types';

const MOCK_LAND: GeoJsonFeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-5, 34],
            [25, 34],
            [25, 45],
            [-5, 45],
            [-5, 34],
          ],
        ],
      },
    },
  ],
};

const silhouette = buildCroppedSilhouette({
  bbox: { minLon: -10, minLat: 30, maxLon: 30, maxLat: 50 },
  projection: 'equirectangular',
  resolution: '110m',
  landData: MOCK_LAND,
});
const crop = buildCropSource(silhouette, 3600, {
  rivers: true,
  borders: false,
  admin1: true,
  glaciated: false,
});

describe('studioHandoff', () => {
  it('keeps 3-character node IDs, and gives the rest a free code', () => {
    const used = new Set<string>();
    expect(toProvinceId('ROM', used)).toBe('ROM');
    expect(toProvinceId('ROM', used)).toBe('PAA');
    expect(toProvinceId('n-01', used)).toBe('N01');
    expect(toProvinceId('long_name_123', used)).toBe('PAB');
    expect(used).toEqual(new Set(['ROM', 'PAA', 'N01', 'PAB']));
  });

  it('turns nodes on a crop into a new map with province codes and borders', () => {
    const { draft } = buildStudioHandoffDraft(
      silhouette,
      [
        { id: 'WST', x: 450, y: 420, type: 'land', is_supply_center: true },
        { id: 'EST', x: 750, y: 420, type: 'land', is_supply_center: true },
        { id: 'SEA', x: 100, y: 120, type: 'sea', is_supply_center: true },
        {
          id: 'Alps',
          x: 600,
          y: 480,
          type: 'impassable',
          is_supply_center: true,
        },
      ],
      crop,
    );
    const provs = draft.nodes.provinces;

    expect(draft.isNewUnsaved).toBe(true);
    expect(draft.manifest.viewBox).toEqual(silhouette.viewBox);
    expect(draft.manifest.id).toMatch(/^custom_[a-z0-9]+$/);
    expect(draft.nodes.powers.map((p) => p.id)).toEqual(['ALPHA', 'OMEGA']);
    expect(draft.lockedSilhouette?.landPolygons).toEqual(
      silhouette.landPolygons,
    );

    // A long ID stays as the name beside a 3-letter code. Only land keeps its supply center.
    expect(provs.PAA).toMatchObject({
      name: 'Alps',
      type: 'IMPASSABLE',
      isSupplyCenter: false,
    });
    expect(provs.SEA).toMatchObject({ type: 'SEA', isSupplyCenter: false });

    // Borders give the edges, and land that touches the sea becomes a coast.
    expect(Object.keys(draft.geometry.provinces)).toHaveLength(4);
    expect(provs.WST).toMatchObject({ type: 'COAST', isSupplyCenter: true });
    expect(provs.WST.fleetAdj['']).toContain('SEA');
    expect(provs.SEA.fleetAdj['']).toContain('WST');
  });

  it('keeps the crop through redrawing borders and removing a province', () => {
    const { draft } = buildStudioHandoffDraft(
      silhouette,
      [
        { id: 'WST', x: 450, y: 420, type: 'land', is_supply_center: true },
        { id: 'EST', x: 750, y: 420, type: 'land', is_supply_center: true },
        { id: 'SEA', x: 100, y: 120, type: 'sea', is_supply_center: false },
      ],
      crop,
    );
    const moved = {
      ...draft,
      nodePositions: { ...draft.nodePositions, WST: { x: 400, y: 500 } },
    };
    const redrawn = regenerateDraftBorders(moved, DEFAULT_BORDER_OPTIONS);
    expect(redrawn.geometry.crop).toEqual(crop);
    expect(redrawn.geometry.provinces.WST).not.toEqual(
      draft.geometry.provinces.WST,
    );
    expect(redrawn.style.provinces.WST.unit).toEqual([400, 500]);
    expect(removeProvinceFromDraft(redrawn, 'WST').geometry.crop).toEqual(crop);
  });

  it('leaves a map with no coastline alone when asked to redraw it', () => {
    const { lockedSilhouette: _none, ...older } = buildStudioHandoffDraft(
      silhouette,
      [{ id: 'WST', x: 450, y: 420, type: 'land', is_supply_center: true }],
      crop,
    ).draft;
    expect(regenerateDraftBorders(older, DEFAULT_BORDER_OPTIONS)).toBe(older);
  });
});
