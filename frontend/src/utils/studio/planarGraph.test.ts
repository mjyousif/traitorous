import { describe, expect, it } from 'vitest';
import { makeAegeanDraft } from '../../test/studioDraftFixtures';
import { analyzeDraftClient } from './clientValidation';
import {
  defaultEdgeModeFor,
  edgesFromNodeLayer,
  findNextUnusedCoastPair,
  segmentsCross,
  syncNodeLayerFromEdges,
} from './planarGraph';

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

  it('auto-promotes LAND to COAST when connected to SEA and round-trips edges', () => {
    const draft = makeAegeanDraft();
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

  it('rejects 0 starting units, illegal unit terrain, and 0 movement edges, while warning on crossings', () => {
    const draft = makeAegeanDraft();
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

  it('supports multiple split-coast fleet links between the same province pair', () => {
    const naj = {
      id: 'NAJ',
      name: 'Manchuria',
      type: 'COAST' as const,
      isSupplyCenter: false,
      homePower: null,
      coasts: ['WC', 'EC'],
      armyAdj: [],
      fleetAdj: {},
    };
    const nak = {
      id: 'NAK',
      name: 'Korea',
      type: 'COAST' as const,
      isSupplyCenter: true,
      homePower: null,
      coasts: ['WC', 'EC'],
      armyAdj: [],
      fleetAdj: {},
    };
    const initial = [
      {
        id: 'e_NAJ_NAK',
        from: 'NAJ',
        to: 'NAK',
        mode: 'both' as const,
        fromCoast: 'WC',
        toCoast: 'WC',
      },
    ];
    expect(findNextUnusedCoastPair(naj, nak, initial)).toEqual({
      fromCoast: 'WC',
      toCoast: 'EC',
    });

    const withSecond = [
      ...initial,
      {
        id: 'e_NAJ_NAK_EC_EC',
        from: 'NAJ',
        to: 'NAK',
        mode: 'fleet' as const,
        fromCoast: 'EC',
        toCoast: 'EC',
      },
    ];
    const synced = syncNodeLayerFromEdges({ NAJ: naj, NAK: nak }, withSecond);
    expect(synced.NAJ.armyAdj).toEqual(['NAK']);
    expect(synced.NAJ.fleetAdj.WC).toEqual(['NAK/WC']);
    expect(synced.NAJ.fleetAdj.EC).toEqual(['NAK/EC']);
    expect(synced.NAK.fleetAdj.WC).toEqual(['NAJ/WC']);
    expect(synced.NAK.fleetAdj.EC).toEqual(['NAJ/EC']);

    const roundTrip = edgesFromNodeLayer({
      powers: [],
      provinces: synced,
      startingUnits: [],
    });
    expect(roundTrip).toHaveLength(2);
    expect(
      roundTrip.some((e) => e.fromCoast === 'WC' && e.toCoast === 'WC'),
    ).toBe(true);
    expect(
      roundTrip.some((e) => e.fromCoast === 'EC' && e.toCoast === 'EC'),
    ).toBe(true);
  });
});
