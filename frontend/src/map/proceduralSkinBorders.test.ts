import { describe, expect, it } from 'vitest';
import type { GeometryLayer, MapViewBox, NodeLayer } from '../types/mapPack';
import {
  buildProceduralBordersSvg,
  buildProceduralForegroundSvg,
  displace,
  parsePathRings,
} from './proceduralSkinBorders';

const viewBox: MapViewBox = { x: 0, y: 0, width: 200, height: 100 };

const nodes: NodeLayer = {
  powers: [
    { id: 'ALP', name: 'Alpha', shortName: 'Alpha', adjective: 'Alphan' },
    { id: 'OMG', name: 'Omega', shortName: 'Omega', adjective: 'Omegan' },
  ],
  provinces: {
    AAA: {
      id: 'AAA',
      name: 'A',
      type: 'COAST',
      isSupplyCenter: true,
      homePower: 'ALP',
      coasts: [],
      armyAdj: ['BBB'],
      fleetAdj: { '': ['SE1'] },
    },
    BBB: {
      id: 'BBB',
      name: 'B',
      type: 'COAST',
      isSupplyCenter: true,
      homePower: 'OMG',
      coasts: [],
      armyAdj: ['AAA'],
      fleetAdj: { '': ['SE2'] },
    },
    SE1: {
      id: 'SE1',
      name: 'Sea 1',
      type: 'SEA',
      isSupplyCenter: false,
      homePower: null,
      coasts: [],
      armyAdj: [],
      fleetAdj: { '': ['SE2'] },
    },
    SE2: {
      id: 'SE2',
      name: 'Sea 2',
      type: 'SEA',
      isSupplyCenter: false,
      homePower: null,
      coasts: [],
      armyAdj: [],
      fleetAdj: { '': ['SE1'] },
    },
  },
  startingUnits: [],
};

const geometry: GeometryLayer = {
  provinces: {
    AAA: { path: 'M0,0 L100,0 L100,50 L0,50 Z' },
    BBB: { path: 'M100,0 L200,0 L200,50 L100,50 Z' },
    SE1: { path: 'M0,50 L100,50 L100,100 L0,100 Z' },
    SE2: { path: 'M100,50 L200,50 L200,100 L100,100 Z' },
  },
  impassableShapes: [],
};

describe('proceduralSkinBorders', () => {
  it('parses closed rings including H/V commands', () => {
    const rings = parsePathRings('M10,10 H50 V40 H10 Z');
    expect(rings).toHaveLength(1);
    expect(rings[0]).toHaveLength(5);
    expect(rings[0][4]).toEqual({ x: 10, y: 10 });
  });

  it('produces deterministic wobble matching a smooth displacement', () => {
    const p1 = displace(42, 77);
    const p2 = displace(42, 77);
    expect(p1).toEqual(p2);
    expect(Math.hypot(p1.x - 42, p1.y - 77)).toBeLessThanOrEqual(1.2);
  });

  it('extracts shared land borders with data-between', () => {
    const svg = buildProceduralBordersSvg(nodes, geometry, viewBox);
    expect(svg).toContain('data-between="AAA BBB"');
    expect(svg).toContain('M100,0L100,50');
    expect(svg).not.toContain('SE1');
  });

  it('builds coastline and sea border foregrounds for table and table-light', () => {
    const tableFg = buildProceduralForegroundSvg(
      'table',
      nodes,
      geometry,
      viewBox,
    );
    expect(tableFg).toContain('#a8946d');
    expect(tableFg).toContain('#7fa9b4');
    expect(tableFg).toContain('stroke-dasharray="5 4"');
    expect(tableFg).not.toContain('<filter');

    const lightFg = buildProceduralForegroundSvg(
      'table-light',
      nodes,
      geometry,
      viewBox,
    );
    expect(lightFg).toContain('#5f4b38');
    expect(lightFg).toContain('#eef4f1');
  });

  it('builds wobbled foregrounds with land borders for lamplit and pearl', () => {
    const lamplitFg = buildProceduralForegroundSvg(
      'lamplit',
      nodes,
      geometry,
      viewBox,
    );
    expect(lamplitFg).toContain('#c9a04a');
    expect(lamplitFg).not.toContain('<filter');

    const pearlFg = buildProceduralForegroundSvg(
      'pearl',
      nodes,
      geometry,
      viewBox,
    );
    expect(pearlFg).toContain('#4c6b94');
    expect(pearlFg).not.toContain('<filter');
  });

  it('detects shared land borders even with T-junction vertex splits', () => {
    const tGeom: GeometryLayer = {
      provinces: {
        // AAA has a split midpoint at (100,25) while BBB has one single segment (100,0)->(100,50).
        AAA: { path: 'M0,0 L100,0 L100,25 L100,50 L0,50 Z' },
        BBB: { path: 'M100,0 L200,0 L200,50 L100,50 Z' },
      },
      impassableShapes: [],
    };
    const svg = buildProceduralBordersSvg(nodes, tGeom, viewBox);
    expect(svg).toContain('data-between="AAA BBB"');
  });

  it('clips sea Voronoi edges that cut across land provinces', () => {
    const overlapGeom: GeometryLayer = {
      provinces: {
        // Land band spans y=0..60; sea Voronoi cells span y=0..100 with shared edge at x=100.
        AAA: { path: 'M0,0 L200,0 L200,60 L0,60 Z' },
        SE1: { path: 'M0,0 L100,0 L100,100 L0,100 Z' },
        SE2: { path: 'M100,0 L200,0 L200,100 L100,100 Z' },
      },
      impassableShapes: [],
    };
    const fg = buildProceduralForegroundSvg(
      'table',
      nodes,
      overlapGeom,
      viewBox,
    );
    // The sea-border path must only run in y >= 60 (water), not y=0..50 (land).
    expect(fg).toContain('stroke-dasharray="5 4"');
    expect(fg).not.toContain('M100,0L100,');
  });
});
