import { describe, expect, it } from 'vitest';
import { createAegeanStarterDraft } from '../studioTemplates';
import { buildCroppedSilhouette } from './silhouetteGeometry';
import {
  buildStudioHandoffDraft,
  rasterizeLandMaskToTerrainGrid,
  toDatcProvinceId,
} from './studioHandoff';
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

describe('studioHandoff', () => {
  it('normalizes node IDs into unique DATC-safe 3-char codes avoiding reserved keywords', () => {
    const used = new Set<string>();
    expect(toDatcProvinceId('THE', used)).toBe('PAA');
    expect(toDatcProvinceId('CUT', used)).toBe('PAB');
    expect(toDatcProvinceId('VIA', used)).toBe('PAC');
    expect(toDatcProvinceId('ROM', used)).toBe('ROM');
    expect(toDatcProvinceId('ROM', used)).toBe('PAD');
    expect(toDatcProvinceId('N01', used)).toBe('PAE');
    const longId = toDatcProvinceId('long_name_123', used);
    expect(longId).toMatch(/^[A-Z0-9]{3}$/);
    expect(longId).toMatch(/[A-Z]{2}/);
  });

  it('rasterizes clipped land polygons and impassable nodes into a TerrainMaskGrid', () => {
    const sil = buildCroppedSilhouette({
      bbox: { minLon: -10, minLat: 30, maxLon: 30, maxLat: 50 },
      projection: 'equirectangular',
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
      projection: 'equirectangular',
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

    expect(draft.manifest.viewBox).toEqual(sil.viewBox);
    expect(draft.manifest.id).not.toBe(starter.manifest.id);
    expect(draft.manifest.id).toMatch(/^[a-z0-9_]+$/);
    expect(draft.isNewUnsaved).toBe(true);
    expect(draft.meta.isPublic).toBe(false);
    expect(draft.meta.rulesLocked).toBe(false);
    expect(draft.manifest.startYear).toBe(1901);
    expect(draft.nodes.powers.map((p) => p.id)).toEqual(['ALPHA', 'OMEGA']);
    expect(terrainMask.width).toBe(240);
    expect(summary).toContain('exact vector silhouette');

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

  it('does not leak previous draft art, flags, skins, or coastTags on a second handoff', () => {
    const sil = buildCroppedSilhouette({
      bbox: { minLon: -10, minLat: 30, maxLon: 30, maxLat: 50 },
      projection: 'equirectangular',
      resolution: '110m',
      landData: MOCK_LAND,
    });
    const prev = createAegeanStarterDraft();
    prev.manifest.layers.art = {
      background: { kind: 'image', asset: 'art/background.png' },
    };
    prev.manifest.layers.flags = {
      ATHENS: { kind: 'svg', asset: 'art/flags/athens.svg' },
    };
    prev.style.coastTags = [{ id: 'NC', text: 'NC', svg: '<text>NC</text>' }];
    prev.style.powers.ATHENS.flag = {
      kind: 'svg',
      asset: 'art/flags/athens.svg',
    };

    const { draft } = buildStudioHandoffDraft(
      prev,
      sil,
      [
        { id: 'N01', x: 520, y: 420, type: 'land', is_supply_center: true },
        { id: 'N02', x: 100, y: 120, type: 'sea', is_supply_center: false },
      ],
      [['N01', 'N02']],
    );

    expect(draft.manifest.layers.art).toEqual({});
    expect(draft.manifest.layers.flags).toBeUndefined();
    expect(draft.style.coastTags).toEqual([]);
    for (const ps of Object.values(draft.style.powers)) {
      expect(ps.flag).toBeUndefined();
    }
  });

  it('auto-generates border-aware edges and promotes coastal provinces when no edges are passed', () => {
    const sil = buildCroppedSilhouette({
      bbox: { minLon: -10, minLat: 30, maxLon: 30, maxLat: 50 },
      projection: 'equirectangular',
      resolution: '110m',
      landData: MOCK_LAND,
    });
    const starter = createAegeanStarterDraft();
    const { draft, summary } = buildStudioHandoffDraft(
      starter,
      sil,
      [
        { id: 'WST', x: 450, y: 420, type: 'land', is_supply_center: true },
        { id: 'EST', x: 750, y: 420, type: 'land', is_supply_center: true },
        { id: 'SEA', x: 100, y: 120, type: 'sea', is_supply_center: false },
      ],
      [],
    );

    expect(draft.edges.length).toBeGreaterThanOrEqual(2);
    expect(
      draft.edges.some(
        (e) =>
          (e.from === 'WST' && e.to === 'EST') ||
          (e.from === 'EST' && e.to === 'WST'),
      ),
    ).toBe(true);
    expect(draft.nodes.provinces.WST.type).toBe('COAST');
    expect(summary).toContain('border-derived edges');
  });
});
