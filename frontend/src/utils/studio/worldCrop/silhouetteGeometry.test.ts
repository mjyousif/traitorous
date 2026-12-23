import { describe, expect, it } from 'vitest';
import {
  buildCroppedSilhouette,
  buildSilhouetteExport,
  buildVoronoiCells,
  classifyPointInLandMask,
  polygonCentroid,
} from './silhouetteGeometry';
import {
  DEFAULT_VIEWBOX,
  type GeoJsonFeatureCollection,
  type ProjectedPolygon,
} from './types';

describe('silhouetteGeometry', () => {
  const islandWithLake: ProjectedPolygon[] = [
    {
      outer: [
        { x: 100, y: 100 },
        { x: 500, y: 100 },
        { x: 500, y: 500 },
        { x: 100, y: 500 },
      ],
      holes: [
        [
          { x: 250, y: 250 },
          { x: 350, y: 250 },
          { x: 350, y: 350 },
          { x: 250, y: 350 },
        ],
      ],
    },
  ];

  it('classifies land points, sea points, and inland lake holes accurately', () => {
    expect(classifyPointInLandMask({ x: 150, y: 150 }, islandWithLake)).toBe(
      'land',
    );
    expect(classifyPointInLandMask({ x: 50, y: 50 }, islandWithLake)).toBe(
      'sea',
    );
    expect(classifyPointInLandMask({ x: 300, y: 300 }, islandWithLake)).toBe(
      'sea',
    );
  });

  it('builds cropped silhouettes, land mask GeoJSON, Voronoi cells, and export contract', () => {
    const landData: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [5, 35],
                [20, 35],
                [20, 45],
                [5, 45],
                [5, 35],
              ],
            ],
          },
        },
      ],
    };

    const sil = buildCroppedSilhouette({
      bbox: { minLon: 0, minLat: 30, maxLon: 30, maxLat: 50 },
      projection: 'albers',
      resolution: '110m',
      landData,
      maxVertices: 2000,
    });

    expect(sil.viewBox).toEqual(DEFAULT_VIEWBOX);
    expect(sil.landPolygons.length).toBe(1);
    expect(sil.landMaskGeoJson.type).toBe('FeatureCollection');
    expect(sil.landMaskGeoJson.features).toHaveLength(1);
    expect(sil.svgCoastline).toContain('viewBox="0 0 1200 900"');

    const center = polygonCentroid(sil.landPolygons[0].outer);
    expect(classifyPointInLandMask(center, sil.landPolygons)).toBe('land');

    const nodes = [
      {
        id: 'N01',
        x: Math.round(center.x),
        y: Math.round(center.y),
        type: 'land' as const,
        is_supply_center: true,
      },
      {
        id: 'N02',
        x: 60,
        y: 60,
        type: 'sea' as const,
        is_supply_center: false,
      },
    ];
    const cells = buildVoronoiCells(nodes, DEFAULT_VIEWBOX);
    expect(cells).toHaveLength(2);
    expect(cells[0].pathD).toBeTruthy();

    const exported = buildSilhouetteExport(sil, nodes, [['N01', 'N02']]);
    expect(exported.viewBox).toEqual(DEFAULT_VIEWBOX);
    expect(exported.nodes).toEqual([
      {
        id: 'N01',
        x: Math.round(center.x),
        y: Math.round(center.y),
        type: 'land',
        is_supply_center: true,
      },
      {
        id: 'N02',
        x: 60,
        y: 60,
        type: 'sea',
        is_supply_center: false,
      },
    ]);
    expect(exported.edges).toEqual([['N01', 'N02']]);
  });
});
