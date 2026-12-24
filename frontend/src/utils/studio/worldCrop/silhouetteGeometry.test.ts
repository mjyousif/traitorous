import { describe, expect, it } from 'vitest';
import { generateVoronoiEdges } from './silhouetteEdges';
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
      projection: 'equirectangular',
      resolution: '110m',
      landData,
      maxVertices: 2000,
    });

    expect(sil.viewBox).toEqual({ x: 0, y: 0, width: 1200, height: 1044 });
    expect(sil.landPolygons.length).toBe(1);
    expect(sil.landMaskGeoJson.type).toBe('FeatureCollection');
    expect(sil.landMaskGeoJson.features).toHaveLength(1);
    expect(sil.svgCoastline).toContain('viewBox="0 0 1200 1044"');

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
    expect(exported.viewBox).toEqual(sil.viewBox);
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

  it('filters invalid cross-terrain edges and quad-flips across straits', () => {
    const viewBox = { x: 0, y: 0, width: 400, height: 300 };
    const topLand: ProjectedPolygon = {
      outer: [
        { x: 100, y: 20 },
        { x: 300, y: 20 },
        { x: 300, y: 110 },
        { x: 100, y: 110 },
      ],
      holes: [],
    };
    const bottomLand: ProjectedPolygon = {
      outer: [
        { x: 100, y: 190 },
        { x: 300, y: 190 },
        { x: 300, y: 280 },
        { x: 100, y: 280 },
      ],
      holes: [],
    };
    // Strait runs horizontally at y=110..190 between topLand and bottomLand.
    // Close land nodes (200,95)-(200,205) form the rejected land-land diagonal;
    // wider sea nodes (120,150)-(280,150) should flip in across the open strait.
    const nodes = [
      {
        id: 'T',
        x: 200,
        y: 95,
        type: 'land' as const,
        is_supply_center: false,
      },
      {
        id: 'B',
        x: 200,
        y: 205,
        type: 'land' as const,
        is_supply_center: false,
      },
      {
        id: 'W',
        x: 120,
        y: 150,
        type: 'sea' as const,
        is_supply_center: false,
      },
      {
        id: 'E',
        x: 280,
        y: 150,
        type: 'sea' as const,
        is_supply_center: false,
      },
    ];
    const edges = generateVoronoiEdges(nodes, viewBox, [topLand, bottomLand]);
    const hasEdge = (u: string, v: string) =>
      edges.some(([a, b]) => (a === u && b === v) || (a === v && b === u));

    expect(hasEdge('T', 'B')).toBe(false);
    expect(hasEdge('W', 'E')).toBe(true);
  });

  it('blocks sea-sea and land-sea edges that jump across an intervening landmass', () => {
    const viewBox = { x: 0, y: 0, width: 400, height: 200 };
    const barrier: ProjectedPolygon = {
      outer: [
        { x: 170, y: 10 },
        { x: 230, y: 10 },
        { x: 230, y: 190 },
        { x: 170, y: 190 },
      ],
      holes: [],
    };
    const leftIsland: ProjectedPolygon = {
      outer: [
        { x: 20, y: 50 },
        { x: 90, y: 50 },
        { x: 90, y: 150 },
        { x: 20, y: 150 },
      ],
      holes: [],
    };
    // Land node on leftIsland -> sea node on the far side of `barrier` must be blocked.
    const nodes = [
      {
        id: 'L',
        x: 55,
        y: 100,
        type: 'land' as const,
        is_supply_center: false,
      },
      {
        id: 'S',
        x: 320,
        y: 100,
        type: 'sea' as const,
        is_supply_center: false,
      },
    ];
    expect(generateVoronoiEdges(nodes, viewBox, [leftIsland, barrier])).toEqual(
      [],
    );
    const seaPair = [
      {
        id: 'S1',
        x: 55,
        y: 100,
        type: 'sea' as const,
        is_supply_center: false,
      },
      {
        id: 'S2',
        x: 320,
        y: 100,
        type: 'sea' as const,
        is_supply_center: false,
      },
    ];
    expect(generateVoronoiEdges(seaPair, viewBox, [barrier])).toEqual([]);
  });

  it('splits Voronoi preview cells by land and sea domains', () => {
    const viewBox = { x: 0, y: 0, width: 400, height: 200 };
    const nodes = [
      {
        id: 'L1',
        x: 100,
        y: 100,
        type: 'land' as const,
        is_supply_center: false,
      },
      {
        id: 'S1',
        x: 300,
        y: 100,
        type: 'sea' as const,
        is_supply_center: false,
      },
    ];
    const cells = buildVoronoiCells(nodes, viewBox);
    expect(cells).toHaveLength(2);
    // Sole sea node owns the full viewBox background (no dark ocean gap around islands).
    const seaCell = cells.find((c) => c.nodeId === 'S1')!;
    expect(seaCell.pathD).toBe('M0 0H400V200H0Z');
  });

  it('rejects Delaunay chord-skip edges along a curved land isthmus (N18-N17-N16)', () => {
    const viewBox = { x: 0, y: 0, width: 400, height: 400 };
    const isthmus: ProjectedPolygon = {
      outer: [
        { x: 100, y: 40 },
        { x: 260, y: 40 },
        { x: 300, y: 200 },
        { x: 260, y: 360 },
        { x: 100, y: 360 },
        { x: 140, y: 200 },
      ],
      holes: [],
    };
    const nodes = [
      {
        id: 'N18',
        x: 170,
        y: 80,
        type: 'land' as const,
        is_supply_center: false,
      },
      {
        id: 'N17',
        x: 215,
        y: 200,
        type: 'land' as const,
        is_supply_center: false,
      },
      {
        id: 'N16',
        x: 170,
        y: 320,
        type: 'land' as const,
        is_supply_center: false,
      },
    ];
    const edges = generateVoronoiEdges(nodes, viewBox, [isthmus]);
    const hasEdge = (u: string, v: string) =>
      edges.some(([a, b]) => (a === u && b === v) || (a === v && b === u));

    expect(hasEdge('N18', 'N17')).toBe(true);
    expect(hasEdge('N17', 'N16')).toBe(true);
    expect(hasEdge('N18', 'N16')).toBe(false);
  });

  it('blocks land-sea edges that cross into another sea zone (N24-N39 past N38)', () => {
    const viewBox = { x: 0, y: 0, width: 400, height: 300 };
    const puertoRico: ProjectedPolygon = {
      outer: [
        { x: 60, y: 60 },
        { x: 120, y: 60 },
        { x: 120, y: 100 },
        { x: 60, y: 100 },
      ],
      holes: [],
    };
    const nodes = [
      {
        id: 'N24',
        x: 90,
        y: 80,
        type: 'land' as const,
        is_supply_center: false,
      },
      {
        id: 'N38',
        x: 95,
        y: 160,
        type: 'sea' as const,
        is_supply_center: false,
      },
      {
        id: 'N39',
        x: 310,
        y: 220,
        type: 'sea' as const,
        is_supply_center: false,
      },
    ];
    const edges = generateVoronoiEdges(nodes, viewBox, [puertoRico]);
    const hasEdge = (u: string, v: string) =>
      edges.some(([a, b]) => (a === u && b === v) || (a === v && b === u));

    expect(hasEdge('N24', 'N38')).toBe(true);
    expect(hasEdge('N24', 'N39')).toBe(false);
  });
});
