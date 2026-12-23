// @vitest-environment jsdom

import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SupplyCenterTimelineChart } from '../components/stats/SupplyCenterTimelineChart';
import { useStandingsSort } from '../components/tools/useStandingsSort';
import type { LoadedMapPack } from '../types/mapPack';
import { computeOrderProgress } from '../utils/orderProgress';
import { buildLoadedMapPack } from './buildMapLayout';
import { setPackFetch } from './mapPackLoader';
import {
  activateMapPack,
  getActiveMapId,
  getLoadedMapPack,
  MapPackProvider,
  setLoadedMapPack,
  useMapPack,
  useMapPackById,
} from './mapPackStore';

function buildCustomTriPack(id = 'custom_tri'): LoadedMapPack {
  const typo = {
    fontStyle: 'normal' as const,
    fontWeight: 600,
    uppercase: false,
    halo: false,
  };
  return buildLoadedMapPack({
    manifest: {
      schemaVersion: 1,
      id,
      version: '1.0.0',
      name: 'Aegean 431',
      viewBox: { x: 0, y: 0, width: 400, height: 300 },
      victoryCenters: 5,
      startSeason: 'Spring',
      startYear: 431,
      layers: { nodes: 'n', geometry: 'g', style: 's', art: {} },
    },
    nodes: {
      powers: [
        {
          id: 'ATHENS',
          name: 'Athens',
          shortName: 'Athens',
          adjective: 'Athenian',
        },
        {
          id: 'SPARTA',
          name: 'Sparta',
          shortName: 'Sparta',
          adjective: 'Spartan',
        },
        {
          id: 'HOLY_ROMAN',
          name: 'Holy Roman',
          shortName: 'Holy Roman',
          adjective: 'Imperial',
        },
      ],
      provinces: {
        ATH: {
          id: 'ATH',
          name: 'Attica',
          type: 'COAST',
          isSupplyCenter: true,
          homePower: 'ATHENS',
          coasts: [],
          armyAdj: ['AEG'],
          fleetAdj: { '': ['AEG'] },
        },
        COR: {
          id: 'COR',
          name: 'Corinth',
          type: 'COAST',
          isSupplyCenter: true,
          homePower: 'SPARTA',
          coasts: [],
          armyAdj: [],
          fleetAdj: { '': [] },
        },
        ROM: {
          id: 'ROM',
          name: 'Rome',
          type: 'LAND',
          isSupplyCenter: true,
          homePower: 'HOLY_ROMAN',
          coasts: [],
          armyAdj: [],
          fleetAdj: {},
        },
        AEG: {
          id: 'AEG',
          name: 'Aegean Sea',
          type: 'SEA',
          isSupplyCenter: false,
          homePower: null,
          coasts: [],
          armyAdj: [],
          fleetAdj: { '': ['ATH'] },
        },
      },
      startingUnits: [],
    },
    geometry: {
      provinces: {
        ATH: { path: 'M0,0 L40,0 L40,40 Z' },
        COR: { path: 'M50,0 L90,0 L90,40 Z' },
        ROM: { path: 'M100,0 L140,0 L140,40 Z' },
        AEG: { path: 'M0,50 L90,50 L90,90 Z' },
      },
      impassableShapes: [],
    },
    style: {
      theme: {
        parchment: '#f3ead8',
        neutralFill: '#e0d6be',
        neutralHoverFill: '#efe8d6',
        seaFill: '#9cc4d9',
        defaultFillOpacity: 0.5,
        defaultHoverOpacity: 0.65,
        defaultShiftOpacity: 0.55,
      },
      typography: { LAND: typo, COAST: typo, SEA: typo, IMPASSABLE: typo },
      powers: {
        ATHENS: {
          color: '#2563eb',
          fillColor: '#60a5fa',
          borderColor: '#1d4ed8',
          lightBg: '#dbeafe',
          uiColor: '#3b82f6',
        },
        SPARTA: {
          color: '#b91c1c',
          fillColor: '#f87171',
          borderColor: '#991b1b',
          lightBg: '#fee2e2',
          uiColor: '#ef4444',
        },
        HOLY_ROMAN: {
          color: '#a16207',
          fillColor: '#facc15',
          borderColor: '#854d0e',
          lightBg: '#fef9c3',
          uiColor: '#eab308',
        },
      },
      provinces: {
        ATH: { unit: [20, 20], star: [20, 10] },
        COR: { unit: [70, 20], star: [70, 10] },
        ROM: { unit: [120, 20], star: [120, 10] },
        AEG: { unit: [45, 70] },
      },
      coastTags: [],
    },
    art: {},
    flags: {},
    openings: { openings: [] },
  });
}

describe('MapPackProvider load errors', () => {
  const defaultPack = getLoadedMapPack('europe_1901');

  afterEach(() => {
    setPackFetch((url, init) => fetch(url, init));
    setLoadedMapPack(defaultPack);
  });

  it('clears a failed load once the mapId switches to a map that is already loaded', async () => {
    setPackFetch(async () => new Response('nope', { status: 500 }));

    const { rerender } = render(
      <MapPackProvider mapId="broken_map_1056" fallback={<p>loading</p>}>
        <p>board</p>
      </MapPackProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Failed to load map resources',
    );
    expect(screen.queryByText('board')).toBeNull();

    rerender(
      <MapPackProvider mapId="europe_1901" fallback={<p>loading</p>}>
        <p>board</p>
      </MapPackProvider>,
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('board')).toBeInTheDocument();
  });

  it('ignores a load that fails after the mapId has switched to a loaded map', async () => {
    let failLoad: (res: Response) => void = () => {};
    setPackFetch(
      () =>
        new Promise<Response>((resolve) => {
          failLoad = resolve;
        }),
    );

    const { rerender } = render(
      <MapPackProvider mapId="broken_map_1056" fallback={<p>loading</p>}>
        <p>board</p>
      </MapPackProvider>,
    );
    rerender(
      <MapPackProvider mapId="europe_1901" fallback={<p>loading</p>}>
        <p>board</p>
      </MapPackProvider>,
    );
    await act(async () => {
      failLoad(new Response('nope', { status: 500 }));
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('board')).toBeInTheDocument();
  });
});

describe('Multi-map store & arbitrary power counts', () => {
  const defaultPack = getLoadedMapPack('europe_1901');

  afterEach(() => {
    setLoadedMapPack(defaultPack);
  });

  it('reads multiple map packs concurrently via useMapPackById without changing activeMapId', async () => {
    const custom = buildCustomTriPack('custom_tri');
    // Seed custom_tri into store then restore europe_1901 as active
    setLoadedMapPack(custom);
    setLoadedMapPack(defaultPack);
    expect(getActiveMapId()).toBe('europe_1901');

    const { result } = renderHook(() => ({
      active: useMapPack(),
      custom: useMapPackById('custom_tri'),
      europe: useMapPackById('europe_1901'),
    }));

    expect(result.current.active.manifest.id).toBe('europe_1901');
    expect(result.current.europe?.allPowers).toHaveLength(7);
    expect(result.current.custom?.allPowers).toEqual([
      'ATHENS',
      'SPARTA',
      'HOLY_ROMAN',
    ]);

    await act(async () => {
      await activateMapPack('custom_tri');
    });
    expect(getActiveMapId()).toBe('custom_tri');
    expect(result.current.active.manifest.victoryCenters).toBe(5);
  });

  it('computes orderProgress, useStandingsSort, and SupplyCenterTimelineChart for 3 powers & victoryCenters=5', () => {
    setLoadedMapPack(buildCustomTriPack('custom_tri'));

    const progress = computeOrderProgress({
      units: [
        {
          id: 'HOL_A_ROM',
          power: 'HOLY_ROMAN',
          unit_type: 'A',
          province: 'ROM',
        },
      ],
      orders: {},
      ownership: { ATH: 'ATHENS', COR: 'ATHENS', ROM: 'HOLY_ROMAN' },
      provinces: {
        ATH: {
          id: 'ATH',
          name: 'Attica',
          type: 'COAST',
          is_supply_center: true,
          home_power: 'ATHENS',
          coasts: [],
          army_adj: [],
          fleet_adj: {},
        },
        COR: {
          id: 'COR',
          name: 'Corinth',
          type: 'COAST',
          is_supply_center: true,
          home_power: 'SPARTA',
          coasts: [],
          army_adj: [],
          fleet_adj: {},
        },
        ROM: {
          id: 'ROM',
          name: 'Rome',
          type: 'LAND',
          is_supply_center: true,
          home_power: 'HOLY_ROMAN',
          coasts: [],
          army_adj: [],
          fleet_adj: {},
        },
      },
      activePower: 'ATHENS',
      issues: [],
      builds: null,
      isAdjustmentPhase: false,
      isRetreatPhase: false,
    });
    expect(progress.scCountByPower).toEqual({
      ATHENS: 2,
      SPARTA: 0,
      HOLY_ROMAN: 1,
    });

    const { result: standings } = renderHook(() =>
      useStandingsSort({ ATH: 'ATHENS', COR: 'ATHENS', ROM: 'HOLY_ROMAN' }, [
        {
          id: 'HOL_A_ROM',
          power: 'HOLY_ROMAN',
          unit_type: 'A',
          province: 'ROM',
        },
      ]),
    );
    expect(standings.current.displayedPowers.map((p) => p.power)).toEqual([
      'ATHENS',
      'HOLY_ROMAN',
      'SPARTA',
    ]);

    render(
      <SupplyCenterTimelineChart
        timeline={[
          {
            label: 'Spring 431',
            season: 'Spring',
            year: 431,
            counts: { ATHENS: 3, SPARTA: 2, HOLY_ROMAN: 1 },
          },
          {
            label: 'Final',
            season: 'Fall',
            year: 432,
            counts: { ATHENS: 5, SPARTA: 0, HOLY_ROMAN: 2 },
          },
        ]}
        winner="ATHENS"
      />,
    );
    const chart = screen.getByTestId('sc-timeline-chart');
    expect(
      chart.querySelector('[data-testid="timeline-series-athens"]'),
    ).not.toBeNull();
    expect(
      chart.querySelector('[data-testid="timeline-series-holy_roman"]'),
    ).not.toBeNull();
    expect(chart.textContent).toContain('5');
    expect(chart.textContent).not.toContain('18');
  });
});
