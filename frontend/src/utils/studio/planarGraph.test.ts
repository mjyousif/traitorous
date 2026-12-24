import { describe, expect, it } from 'vitest';
import { isReservedProvinceId, makeSafePowerId } from './datcKeywords';
import {
  analyzeDraftClient,
  defaultEdgeModeFor,
  edgesFromNodeLayer,
  findCrossingsOnNodeMove,
  findEdgeCrossings,
  segmentsCross,
  syncNodeLayerFromEdges,
} from './planarGraph';
import { createAegeanStarterDraft } from './studioTemplates';

describe('planarGraph', () => {
  it('detects crossing segments while permitting shared endpoints', () => {
    expect(
      segmentsCross(
        { x: 0, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
        { x: 100, y: 0 },
      ),
    ).toBe(true);
    // Shared endpoint (0, 0) is allowed
    expect(
      segmentsCross(
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 0, y: 0 },
        { x: 0, y: 100 },
      ),
    ).toBe(false);
  });

  it('finds edge crossings when adding an edge or moving a node', () => {
    const positions = {
      A: { x: 0, y: 0 },
      B: { x: 100, y: 0 },
      C: { x: 100, y: 100 },
      D: { x: 0, y: 100 },
    };
    const edges = [
      { id: 'e_A_C', from: 'A', to: 'C', mode: 'army' as const },
      { id: 'e_A_B', from: 'A', to: 'B', mode: 'army' as const },
    ];
    expect(findEdgeCrossings(positions, edges, 'B', 'D')).toEqual(['e_A_C']);
    expect(
      findCrossingsOnNodeMove(positions, edges, 'B', { x: 0, y: 150 }),
    ).toEqual([]);
    const edgesWithBD = [
      ...edges,
      { id: 'e_B_D', from: 'B', to: 'D', mode: 'army' as const },
    ];
    expect(
      findCrossingsOnNodeMove(
        { ...positions, B: { x: 0, y: -20 } },
        edgesWithBD,
        'B',
        { x: 100, y: 0 },
      ),
    ).toContain('e_A_C');
  });

  it('auto-promotes LAND to COAST when connected to SEA and round-trips edges', () => {
    const draft = createAegeanStarterDraft();
    const synced = syncNodeLayerFromEdges(draft.nodes.provinces, draft.edges);
    expect(synced.ATH.type).toBe('COAST');
    expect(synced.MAC.type).toBe('LAND');
    expect(synced.AEG.type).toBe('SEA');
    expect(synced.OLY.type).toBe('IMPASSABLE');
    expect(synced.OLY.armyAdj).toEqual([]);
    expect(synced.OLY.fleetAdj).toEqual({});
    expect(
      defaultEdgeModeFor(draft.nodes.provinces.OLY, draft.nodes.provinces.ATH),
    ).toBe('border');
    expect(
      edgesFromNodeLayer({ ...draft.nodes, provinces: synced }).length,
    ).toBe(draft.edges.filter((e) => e.mode !== 'border').length);
    const report = analyzeDraftClient(draft);
    expect(report.valid).toBe(true);
    expect(report.errors).toEqual([]);
  });

  it('flags reserved python-diplomacy province IDs and 3-char power IDs', () => {
    const draft = createAegeanStarterDraft();
    const badDraft = {
      ...draft,
      nodes: {
        ...draft.nodes,
        powers: [
          ...draft.nodes.powers,
          {
            id: 'USA',
            name: 'United States',
            shortName: 'USA',
            adjective: 'American',
          },
        ],
        provinces: {
          ...draft.nodes.provinces,
          THE: {
            ...draft.nodes.provinces.THS,
            id: 'THE',
            name: 'HOLD',
          },
        },
      },
    };
    const report = analyzeDraftClient(badDraft);
    expect(report.valid).toBe(false);
    const codes = new Set(report.errors.map((e) => e.code));
    expect(codes.has('RESERVED_PROVINCE_ID')).toBe(true);
    expect(codes.has('RESERVED_PROVINCE_NAME')).toBe(true);
    expect(codes.has('INVALID_POWER_ID_LENGTH')).toBe(true);
    expect(isReservedProvinceId('THE')).toBe(true);
    expect(isReservedProvinceId('PAR')).toBe(false);
    expect(makeSafePowerId('USA', new Set())).toBe('USA_POWER');
    expect(makeSafePowerId('MAP', new Set())).toBe('MAP_POWER');
  });

  it('rejects 0 starting units, illegal unit terrain, and 0 movement edges, while warning on crossings', () => {
    const draft = createAegeanStarterDraft();
    const emptyUnitsDraft = {
      ...draft,
      edges: [],
      nodes: {
        ...draft.nodes,
        startingUnits: [],
      },
    };
    const emptyReport = analyzeDraftClient(emptyUnitsDraft);
    expect(emptyReport.valid).toBe(false);
    const emptyCodes = new Set(emptyReport.errors.map((e) => e.code));
    expect(emptyCodes.has('NO_STARTING_UNITS')).toBe(true);
    expect(emptyCodes.has('NO_MOVEMENT_EDGES')).toBe(true);

    const badUnitDraft = {
      ...draft,
      nodes: {
        ...draft.nodes,
        startingUnits: [
          {
            id: 'BAD_A',
            power: 'ATHENS',
            unitType: 'A' as const,
            province: 'AEG',
            coast: null,
          },
          {
            id: 'BAD_F',
            power: 'SPARTA',
            unitType: 'F' as const,
            province: 'MAC',
            coast: null,
          },
        ],
      },
    };
    const unitReport = analyzeDraftClient(badUnitDraft);
    expect(unitReport.valid).toBe(false);
    const unitCodes = new Set(unitReport.errors.map((e) => e.code));
    expect(unitCodes.has('ARMY_ON_SEA')).toBe(true);
    expect(unitCodes.has('FLEET_ON_LAND')).toBe(true);

    // Straight-line crossing edges are allowed with no error or PLANAR_CROSSING warning
    const crossingDraft = {
      ...draft,
      edges: [
        { id: 'e_1', from: 'MAC', to: 'NAE', mode: 'army' as const },
        { id: 'e_2', from: 'THR', to: 'THS', mode: 'army' as const },
      ],
    };
    const crossReport = analyzeDraftClient(crossingDraft);
    expect(crossReport.valid).toBe(true);
    expect(crossReport.warnings.some((w) => w.code === 'PLANAR_CROSSING')).toBe(
      false,
    );
    expect(crossReport.errors.some((e) => e.code === 'PLANAR_CROSSING')).toBe(
      false,
    );
  });
});
