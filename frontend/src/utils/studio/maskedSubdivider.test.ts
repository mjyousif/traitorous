import { describe, expect, it } from 'vitest';
import type { MapViewBox, NodeLayer, Point } from '../../types/mapPack';
import { auditBorderFidelity } from './borderFidelity';
import {
  buildMaskedBorderCells,
  type TerrainMaskClass,
} from './maskedSubdivider';
import {
  serializeMultiPolygonPath,
  serializePolygonPath,
} from './polygonGenerator';

function pointInPoly(pt: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    if (
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

describe('maskedSubdivider (Geography-First)', () => {
  it('partitions painted Land/Sea/Impassable masks into domain-locked provinces + decorative impassables', () => {
    const viewBox: MapViewBox = { x: 0, y: 0, width: 800, height: 600 };
    const nodes: NodeLayer = {
      powers: [
        { id: 'WEST', name: 'West', shortName: 'West', adjective: 'Western' },
        { id: 'EAST', name: 'East', shortName: 'East', adjective: 'Eastern' },
      ],
      provinces: {
        WST: {
          id: 'WST',
          name: 'Westland',
          type: 'COAST',
          isSupplyCenter: true,
          homePower: 'WEST',
          coasts: [],
          armyAdj: ['MID'],
          fleetAdj: { '': ['BAY'] },
        },
        MID: {
          id: 'MID',
          name: 'Midgard',
          type: 'LAND',
          isSupplyCenter: true,
          homePower: null,
          coasts: [],
          armyAdj: ['WST', 'EST'],
          fleetAdj: {},
        },
        EST: {
          id: 'EST',
          name: 'Eastport',
          type: 'COAST',
          isSupplyCenter: true,
          homePower: 'EAST',
          coasts: [],
          armyAdj: ['MID'],
          fleetAdj: { '': ['BAY'] },
        },
        BAY: {
          id: 'BAY',
          name: 'South Bay',
          type: 'SEA',
          isSupplyCenter: false,
          homePower: null,
          coasts: [],
          armyAdj: [],
          fleetAdj: { '': ['WST', 'EST'] },
        },
      },
      startingUnits: [],
    };
    const positions: Record<string, Point> = {
      WST: { x: 180, y: 200 },
      MID: { x: 400, y: 180 },
      EST: { x: 620, y: 200 },
      BAY: { x: 400, y: 470 },
    };

    // Northern mainland (y < 330), southern sea (y >= 330), plus decorative island at (140, 480)
    const sampleMask = (pt: Point): TerrainMaskClass => {
      if (Math.hypot(pt.x - 140, pt.y - 480) <= 45) return 2;
      return pt.y < 330 ? 1 : 0;
    };

    const res = buildMaskedBorderCells(
      nodes,
      positions,
      viewBox,
      {
        style: 'dual',
        smoothing: 2,
        organicJitter: 0.18,
        coastRoughness: 0.6,
        inlandMeander: 0.35,
        curveSmoothing: 1,
        straightSeaLanes: true,
        seed: 7,
        autoPlaceAnchors: true,
      },
      sampleMask,
    );

    expect(res.cells.size).toBe(4);
    expect(res.unclaimedLandCells).toBe(0);
    expect(res.unclaimedSeaCells).toBe(0);
    expect(res.decorativeImpassablePolys.length).toBeGreaterThanOrEqual(1);

    for (const [pid, poly] of res.cells.entries()) {
      expect(poly.length).toBeGreaterThanOrEqual(3);
      expect(pointInPoly(positions[pid], poly)).toBe(true);
      const maxY = Math.max(...poly.map((p) => p.y));
      const minY = Math.min(...poly.map((p) => p.y));
      if (nodes.provinces[pid].type === 'SEA') {
        expect(minY).toBeGreaterThanOrEqual(310);
      } else {
        expect(maxY).toBeLessThanOrEqual(350);
      }
    }
  });

  it('Mode C strictly obeys cross-domain coast edges along a multi-province coastline', () => {
    const viewBox: MapViewBox = { x: 0, y: 0, width: 800, height: 600 };
    const nodes: NodeLayer = {
      powers: [
        { id: 'RED', name: 'Red', shortName: 'Red', adjective: 'Red' },
        { id: 'BLUE', name: 'Blue', shortName: 'Blue', adjective: 'Blue' },
      ],
      provinces: {
        NTH_COAST: {
          id: 'NTH_COAST',
          name: 'North Coast',
          type: 'COAST',
          isSupplyCenter: true,
          homePower: 'RED',
          coasts: [],
          armyAdj: ['MID_COAST'],
          fleetAdj: { '': ['W_SEA', 'MID_COAST'] },
        },
        MID_COAST: {
          id: 'MID_COAST',
          name: 'Mid Coast',
          type: 'COAST',
          isSupplyCenter: true,
          homePower: 'RED',
          coasts: [],
          armyAdj: ['NTH_COAST', 'STH_COAST'],
          fleetAdj: { '': ['NTH_COAST', 'STH_COAST', 'W_SEA', 'E_SEA'] },
        },
        STH_COAST: {
          id: 'STH_COAST',
          name: 'South Coast',
          type: 'COAST',
          isSupplyCenter: true,
          homePower: 'BLUE',
          coasts: [],
          armyAdj: ['MID_COAST'],
          fleetAdj: { '': ['MID_COAST', 'E_SEA'] },
        },
        W_SEA: {
          id: 'W_SEA',
          name: 'West Sea',
          type: 'SEA',
          isSupplyCenter: false,
          homePower: null,
          coasts: [],
          armyAdj: [],
          fleetAdj: { '': ['NTH_COAST', 'MID_COAST', 'E_SEA'] },
        },
        E_SEA: {
          id: 'E_SEA',
          name: 'East Sea',
          type: 'SEA',
          isSupplyCenter: false,
          homePower: null,
          coasts: [],
          armyAdj: [],
          fleetAdj: { '': ['MID_COAST', 'STH_COAST', 'W_SEA'] },
        },
      },
      startingUnits: [],
    };
    const positions: Record<string, Point> = {
      NTH_COAST: { x: 240, y: 120 },
      MID_COAST: { x: 240, y: 300 },
      STH_COAST: { x: 240, y: 480 },
      W_SEA: { x: 520, y: 120 },
      E_SEA: { x: 480, y: 420 },
    };
    const edges = [
      { id: 'e1', from: 'NTH_COAST', to: 'MID_COAST', mode: 'both' as const },
      { id: 'e2', from: 'MID_COAST', to: 'STH_COAST', mode: 'both' as const },
      { id: 'e3', from: 'NTH_COAST', to: 'W_SEA', mode: 'fleet' as const },
      { id: 'e4', from: 'MID_COAST', to: 'W_SEA', mode: 'fleet' as const },
      { id: 'e5', from: 'MID_COAST', to: 'E_SEA', mode: 'fleet' as const },
      { id: 'e6', from: 'STH_COAST', to: 'E_SEA', mode: 'fleet' as const },
      { id: 'e7', from: 'W_SEA', to: 'E_SEA', mode: 'fleet' as const },
    ];
    // Western mainland (x < 380), eastern sea (x >= 380)
    const sampleMask = (pt: Point): TerrainMaskClass => (pt.x < 380 ? 1 : 0);

    const res = buildMaskedBorderCells(
      nodes,
      positions,
      viewBox,
      {
        style: 'dual',
        smoothing: 2,
        organicJitter: 0.18,
        coastRoughness: 0.6,
        inlandMeander: 0.35,
        curveSmoothing: 1,
        straightSeaLanes: true,
        seed: 19,
        autoPlaceAnchors: true,
      },
      sampleMask,
      edges,
    );

    expect(res.cells.size).toBe(5);
    const geomProvs: Record<string, { path: string }> = {};
    for (const [pid, poly] of res.cells.entries()) {
      expect(pointInPoly(positions[pid], poly)).toBe(true);
      geomProvs[pid] = { path: serializePolygonPath(poly) };
    }
    const audit = auditBorderFidelity(nodes, edges, {
      provinces: geomProvs,
      impassableShapes: [],
    });
    expect(audit.missingBorders).toEqual([]);
    expect(audit.phantomBorders).toEqual([]);
  });

  it('opens pinched narrow straits, blocks bay teleports, and leaves zero unclaimed cells', () => {
    const viewBox: MapViewBox = { x: 0, y: 0, width: 800, height: 600 };
    const nodes: NodeLayer = {
      powers: [{ id: 'RED', name: 'Red', shortName: 'Red', adjective: 'Red' }],
      provinces: {
        PEN: {
          id: 'PEN',
          name: 'Peninsula',
          type: 'COAST',
          isSupplyCenter: true,
          homePower: 'RED',
          coasts: [],
          armyAdj: [],
          fleetAdj: { '': ['WEST_SEA', 'EAST_SEA'] },
        },
        WEST_SEA: {
          id: 'WEST_SEA',
          name: 'West Sea',
          type: 'SEA',
          isSupplyCenter: false,
          homePower: null,
          coasts: [],
          armyAdj: [],
          fleetAdj: { '': ['PEN', 'EAST_SEA'] },
        },
        EAST_SEA: {
          id: 'EAST_SEA',
          name: 'East Sea',
          type: 'SEA',
          isSupplyCenter: false,
          homePower: null,
          coasts: [],
          armyAdj: [],
          fleetAdj: { '': ['PEN', 'WEST_SEA'] },
        },
      },
      startingUnits: [],
    };
    const positions: Record<string, Point> = {
      PEN: { x: 400, y: 150 },
      WEST_SEA: { x: 180, y: 380 },
      EAST_SEA: { x: 640, y: 380 },
    };
    const edges = [
      { id: 'e1', from: 'PEN', to: 'WEST_SEA', mode: 'fleet' as const },
      { id: 'e2', from: 'PEN', to: 'EAST_SEA', mode: 'fleet' as const },
      { id: 'e3', from: 'WEST_SEA', to: 'EAST_SEA', mode: 'fleet' as const },
    ];
    // Penninsula on top, closed bay inside PEN (so EAST_SEA must not teleport into it),
    // and an impassable island nearly pinching WEST_SEA <-> EAST_SEA down to a 10px strait.
    const sampleMask = (pt: Point): TerrainMaskClass => {
      if (pt.y < 290) {
        // Enclosed pocket inside PEN adjacent to WEST_SEA
        if (Math.hypot(pt.x - 360, pt.y - 245) < 18) return 0;
        return 1;
      }
      // Detached multi-island piece of PEN inside southern EAST_SEA region
      if (Math.hypot(pt.x - 580, pt.y - 340) < 32) return 1;
      // Impassable island leaving a thin 10px strait at y in [290, 300]
      if (pt.x > 330 && pt.x < 470 && pt.y > 299) return 2;
      return 0;
    };

    const res = buildMaskedBorderCells(
      nodes,
      positions,
      viewBox,
      {
        style: 'dual',
        smoothing: 2,
        organicJitter: 0.18,
        coastRoughness: 0.6,
        inlandMeander: 0.35,
        curveSmoothing: 1,
        straightSeaLanes: true,
        seed: 23,
        autoPlaceAnchors: true,
      },
      sampleMask,
      edges,
    );

    expect(res.unclaimedLandCells).toBe(0);
    expect(res.unclaimedSeaCells).toBe(0);
    expect(res.cells.size).toBe(3);
    expect((res.multiCells.get('PEN') ?? []).length).toBeGreaterThanOrEqual(2);

    const geomProvs: Record<string, { path: string }> = {};
    for (const [pid, rings] of res.multiCells.entries()) {
      geomProvs[pid] = { path: serializeMultiPolygonPath(rings) };
    }
    const audit = auditBorderFidelity(nodes, edges, {
      provinces: geomProvs,
      impassableShapes: [],
    });
    expect(audit.missingBorders).toEqual([]);
    expect(audit.phantomBorders).toEqual([]);
  });
});
