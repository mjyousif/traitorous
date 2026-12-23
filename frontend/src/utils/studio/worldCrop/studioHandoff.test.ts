import { describe, expect, it } from 'vitest';
import { createAegeanStarterDraft } from '../studioTemplates';
import { buildCroppedSilhouette } from './silhouetteGeometry';
import {
  buildStudioHandoffDraft,
  rasterizeLandMaskToTerrainGrid,
  toDatcProvinceId,
} from './studioHandoff';
import { DEFAULT_VIEWBOX, type GeoJsonFeatureCollection } from './types';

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

describe('studioHandoff', () => {
  it('normalizes node IDs into unique DATC-safe 3-char codes avoiding reserved keywords', () => {
    const used = new Set<string>();
    expect(toDatcProvinceId('THE', used)).toBe('P01');
    expect(toDatcProvinceId('CUT', used)).toBe('P02');
    expect(toDatcProvinceId('VIA', used)).toBe('P03');
    expect(toDatcProvinceId('ROM', used)).toBe('ROM');
    expect(toDatcProvinceId('ROM', used)).toBe('P04');
    expect(toDatcProvinceId('N01', used)).toBe('N01');
    expect(toDatcProvinceId('long_name_123', used)).toMatch(/^[A-Z0-9]{3}$/);
  });

  it('rasterizes clipped land polygons and impassable nodes into a TerrainMaskGrid', () => {
    const sil = buildCroppedSilhouette({
      bbox: { minLon: -10, minLat: 30, maxLon: 30, maxLat: 50 },
      projection: 'albers',
      resolution: '110m',
      landData: MOCK_LAND,
    });
    const grid = rasterizeLandMaskToTerrainGrid(
      sil,
      [
        {
          id: 'IMP',
          x: 600,
          y: 450,
          type: 'impassable',
          is_supply_center: false,
        },
      ],
      60,
    );
    expect(grid.width).toBe(60);
    expect(Array.from(grid.data)).toContain(0); // sea
    expect(Array.from(grid.data)).toContain(1); // land
    expect(Array.from(grid.data)).toContain(2); // impassable
  });

  it('promotes sea-adjacent land to COAST, keeps adjacency symmetric, strips invalid SCs, and synthesizes Mode C borders', () => {
    const sil = buildCroppedSilhouette({
      bbox: { minLon: -10, minLat: 30, maxLon: 30, maxLat: 50 },
      projection: 'albers',
      resolution: '110m',
      landData: MOCK_LAND,
    });
    const starter = createAegeanStarterDraft();
    const { draft, terrainMask, summary } = buildStudioHandoffDraft(
      starter,
      sil,
      [
        { id: 'INL', x: 520, y: 420, type: 'land', is_supply_center: true },
        { id: 'CST', x: 640, y: 420, type: 'land', is_supply_center: true },
        { id: 'SEA', x: 100, y: 120, type: 'sea', is_supply_center: true },
        {
          id: 'THE',
          x: 760,
          y: 480,
          type: 'impassable',
          is_supply_center: true,
        },
      ],
      [
        ['INL', 'CST'],
        ['CST', 'SEA'],
        ['CST', 'THE'],
      ],
    );

    expect(draft.manifest.viewBox).toEqual(DEFAULT_VIEWBOX);
    expect(terrainMask.width).toBe(240);
    expect(summary).toContain('Mode C');

    const provs = draft.nodes.provinces;
    expect(provs.INL.type).toBe('LAND');
    expect(provs.INL.isSupplyCenter).toBe(true);
    expect(provs.CST.type).toBe('COAST');
    expect(provs.CST.isSupplyCenter).toBe(true);
    expect(provs.SEA.type).toBe('SEA');
    expect(provs.SEA.isSupplyCenter).toBe(false);
    // Reserved keyword 'THE' gets renamed to a DATC-safe code.
    expect(provs.THE).toBeUndefined();
    const imp = Object.values(provs).find((p) => p.type === 'IMPASSABLE');
    expect(imp).toBeDefined();
    expect(imp!.isSupplyCenter).toBe(false);

    // Symmetric army & fleet adjacencies
    expect(provs.INL.armyAdj).toContain('CST');
    expect(provs.CST.armyAdj).toContain('INL');
    expect(provs.CST.fleetAdj['']).toContain('SEA');
    expect(provs.SEA.fleetAdj['']).toContain('CST');

    // Mode C generated polygon geometry
    expect(Object.keys(draft.geometry.provinces).length).toBeGreaterThanOrEqual(
      3,
    );
  });
});
