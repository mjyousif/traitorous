import { Delaunay } from 'd3-delaunay';
import type {
  GeometryLayer,
  NodeLayer,
  Point,
  ProvinceStyle,
} from '../types/mapPack';
import { syncNodeLayerFromEdges } from '../utils/studio/planarGraph';
import {
  DEFAULT_STUDIO_THEME,
  DEFAULT_STUDIO_TYPOGRAPHY,
  type StudioDraft,
  type StudioEdge,
} from '../utils/studio/studioTypes';

const VIEW_BOX = { x: 0, y: 0, width: 960, height: 680 };

/** One Voronoi cell per province, with its markers on the node. */
function voronoiBorders(
  nodes: NodeLayer,
  positions: Record<string, Point>,
): {
  geometry: GeometryLayer;
  provinceStyles: Record<string, ProvinceStyle>;
} {
  const ids = Object.keys(positions);
  const voronoi = Delaunay.from(
    ids,
    (id) => positions[id].x,
    (id) => positions[id].y,
  ).voronoi([0, 0, VIEW_BOX.width, VIEW_BOX.height]);
  const geometry: GeometryLayer = { provinces: {}, impassableShapes: [] };
  const provinceStyles: Record<string, ProvinceStyle> = {};
  ids.forEach((id, index) => {
    const ring = voronoi.cellPolygon(index).slice(0, -1);
    const path = `M${ring.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`).join(' L')} Z`;
    geometry.provinces[id] = { path };
    const { type, isSupplyCenter } = nodes.provinces[id];
    if (type === 'IMPASSABLE') {
      geometry.impassableShapes.push({
        id: `impassable_${id}`,
        kind: 'path',
        geometry: path,
      });
    }
    const { x, y } = positions[id];
    provinceStyles[id] = {
      unit: [x, y],
      ...(isSupplyCenter && { star: [x - 16, y - 16] as [number, number] }),
      name: { x, y: y + 18, angle: 0, size: type === 'SEA' ? 11 : 12 },
    };
  });
  return { geometry, provinceStyles };
}

/** A valid 3-power, 14-province draft with land, coasts, seas and one impassable province. */
export function makeAegeanDraft(mapId = 'aegean_test'): StudioDraft {
  const nodePositions: Record<string, Point> = {
    MAC: { x: 240, y: 120 },
    THR: { x: 520, y: 120 },
    BYZ: { x: 760, y: 150 },
    OLY: { x: 180, y: 270 },
    THS: { x: 350, y: 260 },
    NAE: { x: 560, y: 270 },
    TRO: { x: 780, y: 300 },
    ATH: { x: 320, y: 380 },
    COR: { x: 180, y: 420 },
    AEG: { x: 530, y: 410 },
    ION: { x: 155, y: 565 },
    LAC: { x: 350, y: 495 },
    CRE: { x: 560, y: 585 },
    RHO: { x: 780, y: 500 },
  };
  const edges: StudioEdge[] = [
    { id: 'e_MAC_THR', from: 'MAC', to: 'THR', mode: 'army' },
    { id: 'e_MAC_OLY', from: 'MAC', to: 'OLY', mode: 'border' },
    { id: 'e_MAC_THS', from: 'MAC', to: 'THS', mode: 'army' },
    { id: 'e_THR_BYZ', from: 'THR', to: 'BYZ', mode: 'both' },
    { id: 'e_THR_NAE', from: 'THR', to: 'NAE', mode: 'fleet' },
    { id: 'e_BYZ_NAE', from: 'BYZ', to: 'NAE', mode: 'fleet' },
    { id: 'e_BYZ_TRO', from: 'BYZ', to: 'TRO', mode: 'both' },
    { id: 'e_OLY_THS', from: 'OLY', to: 'THS', mode: 'border' },
    { id: 'e_ATH_OLY', from: 'ATH', to: 'OLY', mode: 'border' },
    { id: 'e_COR_OLY', from: 'COR', to: 'OLY', mode: 'border' },
    { id: 'e_THS_THR', from: 'THS', to: 'THR', mode: 'both' },
    { id: 'e_THS_NAE', from: 'THS', to: 'NAE', mode: 'fleet' },
    { id: 'e_THS_ATH', from: 'THS', to: 'ATH', mode: 'both' },
    { id: 'e_NAE_TRO', from: 'NAE', to: 'TRO', mode: 'fleet' },
    { id: 'e_NAE_AEG', from: 'NAE', to: 'AEG', mode: 'fleet' },
    { id: 'e_TRO_RHO', from: 'TRO', to: 'RHO', mode: 'both' },
    { id: 'e_TRO_AEG', from: 'TRO', to: 'AEG', mode: 'fleet' },
    { id: 'e_ATH_COR', from: 'ATH', to: 'COR', mode: 'both' },
    { id: 'e_ATH_AEG', from: 'ATH', to: 'AEG', mode: 'fleet' },
    { id: 'e_ATH_LAC', from: 'ATH', to: 'LAC', mode: 'both' },
    { id: 'e_COR_ION', from: 'COR', to: 'ION', mode: 'fleet' },
    { id: 'e_COR_LAC', from: 'COR', to: 'LAC', mode: 'both' },
    { id: 'e_ION_LAC', from: 'ION', to: 'LAC', mode: 'fleet' },
    { id: 'e_ION_CRE', from: 'ION', to: 'CRE', mode: 'fleet' },
    { id: 'e_AEG_LAC', from: 'AEG', to: 'LAC', mode: 'fleet' },
    { id: 'e_AEG_CRE', from: 'AEG', to: 'CRE', mode: 'fleet' },
    { id: 'e_AEG_RHO', from: 'AEG', to: 'RHO', mode: 'fleet' },
    { id: 'e_CRE_RHO', from: 'CRE', to: 'RHO', mode: 'fleet' },
  ];
  const mk = (
    id: string,
    name: string,
    type: 'LAND' | 'COAST' | 'SEA' | 'IMPASSABLE',
    isSupplyCenter: boolean,
    homePower: string | null = null,
  ) => ({
    id,
    name,
    type,
    isSupplyCenter,
    homePower,
    coasts: [],
    armyAdj: [],
    fleetAdj: {},
  });
  const rawProvinces = {
    MAC: mk('MAC', 'Macedon', 'LAND', true, null),
    THR: mk('THR', 'Thrace', 'COAST', true, 'PERSIA'),
    BYZ: mk('BYZ', 'Byzantion', 'COAST', true, 'PERSIA'),
    OLY: mk('OLY', 'Mt. Olympus', 'IMPASSABLE', false, null),
    THS: mk('THS', 'Thessaly', 'COAST', false, null),
    NAE: mk('NAE', 'North Aegean', 'SEA', false, null),
    TRO: mk('TRO', 'Troad', 'COAST', true, 'PERSIA'),
    ATH: mk('ATH', 'Attica', 'COAST', true, 'ATHENS'),
    COR: mk('COR', 'Corinth', 'COAST', true, 'ATHENS'),
    AEG: mk('AEG', 'Aegean Sea', 'SEA', false, null),
    ION: mk('ION', 'Ionian Sea', 'SEA', false, null),
    LAC: mk('LAC', 'Laconia', 'COAST', true, 'SPARTA'),
    CRE: mk('CRE', 'Crete', 'COAST', true, 'SPARTA'),
    RHO: mk('RHO', 'Rhodes', 'COAST', true, null),
  };
  const nodes: StudioDraft['nodes'] = {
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
        id: 'PERSIA',
        name: 'Persia',
        shortName: 'Persia',
        adjective: 'Persian',
      },
    ],
    provinces: syncNodeLayerFromEdges(rawProvinces, edges),
    startingUnits: [
      {
        id: 'ATH_A_ATH',
        power: 'ATHENS',
        unitType: 'A',
        province: 'ATH',
        coast: null,
      },
      {
        id: 'ATH_F_COR',
        power: 'ATHENS',
        unitType: 'F',
        province: 'COR',
        coast: null,
      },
      {
        id: 'SPA_A_LAC',
        power: 'SPARTA',
        unitType: 'A',
        province: 'LAC',
        coast: null,
      },
      {
        id: 'SPA_F_CRE',
        power: 'SPARTA',
        unitType: 'F',
        province: 'CRE',
        coast: null,
      },
      {
        id: 'PER_A_THR',
        power: 'PERSIA',
        unitType: 'A',
        province: 'THR',
        coast: null,
      },
      {
        id: 'PER_F_BYZ',
        power: 'PERSIA',
        unitType: 'F',
        province: 'BYZ',
        coast: null,
      },
      {
        id: 'PER_A_TRO',
        power: 'PERSIA',
        unitType: 'A',
        province: 'TRO',
        coast: null,
      },
    ],
  };
  const { geometry, provinceStyles } = voronoiBorders(nodes, nodePositions);
  return {
    manifest: {
      schemaVersion: 1,
      id: mapId,
      version: '1.0.0',
      name: 'Aegean 431 BC',
      viewBox: VIEW_BOX,
      victoryCenters: 6,
      startSeason: 'Spring',
      startYear: 431,
      layers: {
        nodes: 'nodes.json',
        geometry: 'geometry.json',
        style: 'style.json',
        art: {},
      },
    },
    nodes,
    geometry,
    style: {
      theme: { ...DEFAULT_STUDIO_THEME },
      typography: { ...DEFAULT_STUDIO_TYPOGRAPHY },
      powers: {
        ATHENS: {
          color: '#2563eb',
          fillColor: '#60a5fa',
          borderColor: '#1d4ed8',
          lightBg: 'rgba(37, 99, 235, 0.16)',
        },
        SPARTA: {
          color: '#b91c1c',
          fillColor: '#f87171',
          borderColor: '#991b1b',
          lightBg: 'rgba(185, 28, 28, 0.16)',
        },
        PERSIA: {
          color: '#a16207',
          fillColor: '#fbbf24',
          borderColor: '#854d0e',
          lightBg: 'rgba(161, 98, 7, 0.16)',
        },
      },
      provinces: provinceStyles,
      coastTags: [],
    },
    openings: { openings: [] },
    nodePositions,
    edges,
    meta: {
      authorId: null,
      isPublic: false,
      isBundled: false,
      updatedAt: null,
    },
    isNewUnsaved: true,
  };
}
