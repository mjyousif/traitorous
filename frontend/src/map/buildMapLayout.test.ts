import { describe, expect, it } from 'vitest';
import type { MapManifest, NodeLayer, StyleLayer } from '../types/mapPack';
import { buildLoadedMapPack } from './buildMapLayout';

describe('buildLoadedMapPack', () => {
  it('orders SEA provinces before LAND provinces even when sea IDs sort alphabetically last', () => {
    const manifest: MapManifest = {
      schemaVersion: 1,
      id: 'sort_test',
      version: '1.0.0',
      name: 'Sort Test',
      viewBox: { x: 0, y: 0, width: 200, height: 200 },
      victoryCenters: 2,
      startSeason: 'Spring',
      startYear: 1901,
      layers: {
        nodes: 'nodes.json',
        geometry: 'geometry.json',
        style: 'style.json',
        art: {},
      },
    };
    const nodes: NodeLayer = {
      powers: [
        { id: 'ALPHA', name: 'Alpha', shortName: 'Alpha', adjective: 'Alphan' },
        { id: 'OMEGA', name: 'Omega', shortName: 'Omega', adjective: 'Omegan' },
      ],
      provinces: {
        AAA: {
          id: 'AAA',
          name: 'Alpha Land',
          type: 'COAST',
          isSupplyCenter: true,
          homePower: 'ALPHA',
          coasts: [],
          armyAdj: [],
          fleetAdj: { '': ['ZEA'] },
        },
        ZEA: {
          id: 'ZEA',
          name: 'Zulu Sea',
          type: 'SEA',
          isSupplyCenter: false,
          homePower: null,
          coasts: [],
          armyAdj: [],
          fleetAdj: { '': ['AAA'] },
        },
      },
      startingUnits: [],
    };
    const style: StyleLayer = {
      theme: {
        parchment: '#efd3b0',
        neutralFill: '#f4d7b5',
        neutralHoverFill: '#fffbeb',
        seaFill: '#9ec5d6',
        defaultFillOpacity: 0.5,
        defaultHoverOpacity: 0.7,
        defaultShiftOpacity: 0.55,
      },
      typography: {
        LAND: {
          fontStyle: 'normal',
          fontWeight: 700,
          uppercase: false,
          halo: true,
        },
        COAST: {
          fontStyle: 'normal',
          fontWeight: 700,
          uppercase: false,
          halo: true,
        },
        SEA: {
          fontStyle: 'italic',
          fontWeight: 600,
          uppercase: true,
          halo: false,
        },
        IMPASSABLE: {
          fontStyle: 'normal',
          fontWeight: 600,
          uppercase: false,
          halo: true,
        },
      },
      powers: {
        ALPHA: {
          color: '#2563eb',
          fillColor: '#60a5fa',
          borderColor: '#1d4ed8',
          lightBg: '#dbeafe',
        },
        OMEGA: {
          color: '#dc2626',
          fillColor: '#f87171',
          borderColor: '#b91c1c',
          lightBg: '#fee2e2',
        },
      },
      provinces: {
        AAA: { unit: [50, 50] },
        ZEA: { unit: [150, 150] },
      },
      coastTags: [],
    };
    const pack = buildLoadedMapPack({
      manifest,
      nodes,
      geometry: {
        provinces: {
          AAA: { path: 'M0,0 L100,0 L100,100 L0,100 Z' },
          ZEA: { path: 'M0,0 L200,0 L200,200 L0,200 Z' },
        },
        impassableShapes: [],
      },
      style,
      art: {},
      flags: {},
    });

    expect(pack.allProvinceGeometries.map((g) => g.id)).toEqual(['ZEA', 'AAA']);
  });
});
