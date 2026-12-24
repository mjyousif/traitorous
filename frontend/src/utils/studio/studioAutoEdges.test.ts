import { describe, expect, it } from 'vitest';
import { generateStudioEdgesForDraft } from './studioAutoEdges';
import { createEmptyScratchDraft } from './studioTemplates';

describe('studioAutoEdges', () => {
  it('derives land-land edges strictly from touching polygons on locked-silhouette drafts', () => {
    const base = createEmptyScratchDraft();
    const draft = {
      ...base,
      manifest: {
        ...base.manifest,
        viewBox: { x: 0, y: 0, width: 400, height: 400 },
      },
      nodes: {
        ...base.nodes,
        provinces: {
          N18: {
            id: 'N18',
            name: 'North',
            type: 'LAND' as const,
            isSupplyCenter: false,
            homePower: null,
            coasts: [],
            armyAdj: [],
            fleetAdj: {},
          },
          N17: {
            id: 'N17',
            name: 'Mid',
            type: 'LAND' as const,
            isSupplyCenter: false,
            homePower: null,
            coasts: [],
            armyAdj: [],
            fleetAdj: {},
          },
          N16: {
            id: 'N16',
            name: 'South',
            type: 'LAND' as const,
            isSupplyCenter: false,
            homePower: null,
            coasts: [],
            armyAdj: [],
            fleetAdj: {},
          },
        },
      },
      nodePositions: {
        N18: { x: 170, y: 80 },
        N17: { x: 215, y: 200 },
        N16: { x: 170, y: 320 },
      },
      geometry: {
        provinces: {
          N18: { path: 'M100,40 L260,40 L260,150 L100,150 Z' },
          N17: { path: 'M100,150 L260,150 L260,250 L100,250 Z' },
          N16: { path: 'M100,250 L260,250 L260,360 L100,360 Z' },
        },
        impassableShapes: [],
      },
      lockedSilhouette: {
        landPolygons: [
          {
            outer: [
              { x: 100, y: 40 },
              { x: 260, y: 40 },
              { x: 260, y: 360 },
              { x: 100, y: 360 },
            ],
            holes: [],
          },
        ],
        referenceLines: [],
      },
    };

    const { edges } = generateStudioEdgesForDraft(draft);
    const ids = edges.map((e) => e.id).sort();
    expect(ids).toEqual(['e_N16_N17', 'e_N17_N18']);
  });

  it('generates planar Gabriel-filtered edges on custom scratch drafts', () => {
    const base = createEmptyScratchDraft();
    const draft = {
      ...base,
      nodes: {
        ...base.nodes,
        provinces: {
          AAA: {
            id: 'AAA',
            name: 'Alpha',
            type: 'LAND' as const,
            isSupplyCenter: false,
            homePower: null,
            coasts: [],
            armyAdj: [],
            fleetAdj: {},
          },
          BBB: {
            id: 'BBB',
            name: 'Beta',
            type: 'LAND' as const,
            isSupplyCenter: false,
            homePower: null,
            coasts: [],
            armyAdj: [],
            fleetAdj: {},
          },
          CCC: {
            id: 'CCC',
            name: 'Gamma',
            type: 'LAND' as const,
            isSupplyCenter: false,
            homePower: null,
            coasts: [],
            armyAdj: [],
            fleetAdj: {},
          },
          SEA: {
            id: 'SEA',
            name: 'Bay',
            type: 'SEA' as const,
            isSupplyCenter: false,
            homePower: null,
            coasts: [],
            armyAdj: [],
            fleetAdj: {},
          },
        },
      },
      nodePositions: {
        AAA: { x: 170, y: 80 },
        BBB: { x: 215, y: 200 },
        CCC: { x: 170, y: 320 },
        SEA: { x: 400, y: 200 },
      },
    };

    const { edges } = generateStudioEdgesForDraft(draft);
    const has = (a: string, b: string) =>
      edges.some(
        (e) => (e.from === a && e.to === b) || (e.from === b && e.to === a),
      );
    expect(has('AAA', 'BBB')).toBe(true);
    expect(has('BBB', 'CCC')).toBe(true);
    expect(has('AAA', 'CCC')).toBe(false);
    expect(has('BBB', 'SEA')).toBe(true);
  });

  it('derives land-sea edges from actual coastline segments (blocks inland N22-N44, keeps coastal N31-N44)', () => {
    const base = createEmptyScratchDraft();
    // Landmass wrapping a gulf bay (N44) on the right:
    // N22 sits completely inland behind N24; N31, N24, and N18 all have coastline on N44.
    const landOuter = [
      { x: 0, y: 0 },
      { x: 380, y: 0 },
      { x: 380, y: 120 },
      { x: 240, y: 120 },
      { x: 240, y: 260 },
      { x: 380, y: 260 },
      { x: 380, y: 380 },
      { x: 0, y: 380 },
    ];
    const mkProv = (id: string, type: 'LAND' | 'SEA') => ({
      id,
      name: id,
      type,
      isSupplyCenter: false,
      homePower: null,
      coasts: [],
      armyAdj: [],
      fleetAdj: {},
    });
    const draft = {
      ...base,
      manifest: {
        ...base.manifest,
        viewBox: { x: 0, y: 0, width: 400, height: 380 },
      },
      nodes: {
        ...base.nodes,
        provinces: {
          N22: mkProv('N22', 'LAND'),
          N31: mkProv('N31', 'LAND'),
          N24: mkProv('N24', 'LAND'),
          N18: mkProv('N18', 'LAND'),
          N44: mkProv('N44', 'SEA'),
        },
      },
      nodePositions: {
        N22: { x: 60, y: 250 },
        N31: { x: 160, y: 120 },
        N24: { x: 200, y: 300 },
        N18: { x: 310, y: 80 },
        N44: { x: 310, y: 190 },
      },
      geometry: {
        provinces: {
          N22: { path: 'M0,180 L140,180 L140,380 L0,380 Z' },
          N31: { path: 'M0,0 L240,0 L240,180 L0,180 Z' },
          N24: {
            path: 'M140,180 L240,180 L240,260 L380,260 L380,380 L140,380 Z',
          },
          N18: { path: 'M240,0 L380,0 L380,120 L240,120 Z' },
          N44: { path: 'M240,120 L400,120 L400,260 L240,260 Z' },
        },
        impassableShapes: [],
      },
      lockedSilhouette: {
        landPolygons: [{ outer: landOuter, holes: [] }],
        referenceLines: [],
      },
    };

    const { edges } = generateStudioEdgesForDraft(draft);
    const has = (a: string, b: string) =>
      edges.some(
        (e) => (e.from === a && e.to === b) || (e.from === b && e.to === a),
      );
    expect(has('N31', 'N44')).toBe(true);
    expect(has('N24', 'N44')).toBe(true);
    expect(has('N18', 'N44')).toBe(true);
    expect(has('N22', 'N44')).toBe(false);
  });

  it('uses rendered polygons even when lockedSilhouette is absent (reloaded saved maps)', () => {
    const base = createEmptyScratchDraft();
    const mkProv = (id: string, type: 'LAND' | 'SEA') => ({
      id,
      name: id,
      type,
      isSupplyCenter: false,
      homePower: null,
      coasts: [],
      armyAdj: [],
      fleetAdj: {},
    });
    const draft = {
      ...base,
      manifest: {
        ...base.manifest,
        viewBox: { x: 0, y: 0, width: 400, height: 380 },
      },
      nodes: {
        ...base.nodes,
        provinces: {
          NWY: mkProv('NWY', 'LAND'),
          FIN: mkProv('FIN', 'LAND'),
          STP: mkProv('STP', 'LAND'),
          INL: mkProv('INL', 'LAND'),
          BAR: mkProv('BAR', 'SEA'),
        },
      },
      // FIN sits between NWY and STP so Gabriel disk would drop NWY-STP without polygons.
      nodePositions: {
        NWY: { x: 60, y: 200 },
        FIN: { x: 180, y: 200 },
        STP: { x: 300, y: 200 },
        INL: { x: 180, y: 340 },
        BAR: { x: 180, y: 40 },
      },
      geometry: {
        provinces: {
          // NWY wraps north above FIN to touch STP along x=220, y=80..120.
          NWY: {
            path: 'M0,80 L220,80 L220,120 L120,120 L120,260 L0,260 Z',
          },
          FIN: { path: 'M120,120 L220,120 L220,260 L120,260 Z' },
          STP: { path: 'M220,80 L400,80 L400,260 L220,260 Z' },
          INL: { path: 'M0,260 L400,260 L400,380 L0,380 Z' },
          BAR: { path: 'M0,0 L400,0 L400,80 L0,80 Z' },
        },
        impassableShapes: [],
      },
      lockedSilhouette: undefined,
    };

    const { edges } = generateStudioEdgesForDraft(draft);
    const has = (a: string, b: string) =>
      edges.some(
        (e) => (e.from === a && e.to === b) || (e.from === b && e.to === a),
      );
    expect(has('NWY', 'STP')).toBe(true);
    expect(has('NWY', 'FIN')).toBe(true);
    expect(has('FIN', 'STP')).toBe(true);
    expect(has('NWY', 'BAR')).toBe(true);
    expect(has('STP', 'BAR')).toBe(true);
    expect(has('FIN', 'BAR')).toBe(false);
    expect(has('INL', 'BAR')).toBe(false);
  });
});
