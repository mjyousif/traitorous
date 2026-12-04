import type { Point, ProvinceStyle } from '../../types/mapPack';
import { edgesFromNodeLayer, syncNodeLayerFromEdges } from './planarGraph';
import { generateBordersFromGraph, parsePolygonPath } from './polygonGenerator';
import {
  DEFAULT_STUDIO_THEME as DEFAULT_THEME,
  DEFAULT_STUDIO_TYPOGRAPHY as DEFAULT_TYPOGRAPHY,
  type StudioDraft,
  type StudioEdge,
  type StudioMapDetailResponse,
} from './studioTypes';

function makeBlankSuffix(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  }
  return (
    Math.random().toString(36).slice(2, 6) +
    Math.random().toString(36).slice(2, 6)
  );
}

/** Minimal valid 2-power, 6-province starter map (passes DATC compilation out of the box). */
export function createBlankStarterDraft(id?: string): StudioDraft {
  const mapId = id ?? `custom_${makeBlankSuffix()}`;
  const viewBox = { x: 0, y: 0, width: 800, height: 600 };
  const nodePositions: Record<string, Point> = {
    ALF: { x: 180, y: 200 },
    BET: { x: 180, y: 400 },
    MID: { x: 400, y: 200 },
    BAY: { x: 400, y: 400 },
    GAM: { x: 620, y: 200 },
    DEL: { x: 620, y: 400 },
  };
  const edges: StudioEdge[] = [
    { id: 'e_ALF_MID', from: 'ALF', to: 'MID', mode: 'army' },
    { id: 'e_ALF_BET', from: 'ALF', to: 'BET', mode: 'army' },
    { id: 'e_BET_BAY', from: 'BET', to: 'BAY', mode: 'fleet' },
    { id: 'e_MID_BAY', from: 'MID', to: 'BAY', mode: 'fleet' },
    { id: 'e_MID_GAM', from: 'MID', to: 'GAM', mode: 'army' },
    { id: 'e_BAY_GAM', from: 'BAY', to: 'GAM', mode: 'fleet' },
    { id: 'e_BAY_DEL', from: 'BAY', to: 'DEL', mode: 'fleet' },
    { id: 'e_GAM_DEL', from: 'GAM', to: 'DEL', mode: 'both' },
  ];
  const rawProvinces: StudioDraft['nodes']['provinces'] = {
    ALF: {
      id: 'ALF',
      name: 'Alpha Prime',
      type: 'LAND',
      isSupplyCenter: true,
      homePower: 'ALPHA',
      coasts: [],
      armyAdj: [],
      fleetAdj: {},
    },
    BET: {
      id: 'BET',
      name: 'Beta Port',
      type: 'COAST',
      isSupplyCenter: true,
      homePower: 'ALPHA',
      coasts: [],
      armyAdj: [],
      fleetAdj: {},
    },
    MID: {
      id: 'MID',
      name: 'Midlands',
      type: 'COAST',
      isSupplyCenter: true,
      homePower: null,
      coasts: [],
      armyAdj: [],
      fleetAdj: {},
    },
    BAY: {
      id: 'BAY',
      name: 'Central Bay',
      type: 'SEA',
      isSupplyCenter: false,
      homePower: null,
      coasts: [],
      armyAdj: [],
      fleetAdj: {},
    },
    GAM: {
      id: 'GAM',
      name: 'Gamma Coast',
      type: 'COAST',
      isSupplyCenter: true,
      homePower: 'OMEGA',
      coasts: [],
      armyAdj: [],
      fleetAdj: {},
    },
    DEL: {
      id: 'DEL',
      name: 'Delta Haven',
      type: 'COAST',
      isSupplyCenter: true,
      homePower: 'OMEGA',
      coasts: [],
      armyAdj: [],
      fleetAdj: {},
    },
  };
  const nodes: StudioDraft['nodes'] = {
    powers: [
      { id: 'ALPHA', name: 'Alpha', shortName: 'Alpha', adjective: 'Alphan' },
      { id: 'OMEGA', name: 'Omega', shortName: 'Omega', adjective: 'Omegan' },
    ],
    provinces: syncNodeLayerFromEdges(rawProvinces, edges),
    startingUnits: [
      {
        id: 'ALP_A_ALF',
        power: 'ALPHA',
        unitType: 'A',
        province: 'ALF',
        coast: null,
      },
      {
        id: 'ALP_F_BET',
        power: 'ALPHA',
        unitType: 'F',
        province: 'BET',
        coast: null,
      },
      {
        id: 'OMG_A_GAM',
        power: 'OMEGA',
        unitType: 'A',
        province: 'GAM',
        coast: null,
      },
      {
        id: 'OMG_F_DEL',
        power: 'OMEGA',
        unitType: 'F',
        province: 'DEL',
        coast: null,
      },
    ],
  };
  const generated = generateBordersFromGraph(
    nodes,
    nodePositions,
    {},
    viewBox,
    {
      style: 'dual',
      smoothing: 2,
      organicJitter: 0.16,
      coastRoughness: 0.55,
      inlandMeander: 0.3,
      curveSmoothing: 1,
      straightSeaLanes: true,
      seed: 7,
      autoPlaceAnchors: true,
    },
    edges,
  );
  return {
    manifest: {
      schemaVersion: 1,
      id: mapId,
      version: '1.0.0',
      name: 'New Custom Theater',
      viewBox,
      victoryCenters: 4,
      startSeason: 'Spring',
      startYear: 1901,
      layers: {
        nodes: 'nodes.json',
        geometry: 'geometry.json',
        style: 'style.json',
        art: {},
      },
    },
    nodes,
    geometry: generated.geometry,
    style: {
      theme: { ...DEFAULT_THEME },
      typography: { ...DEFAULT_TYPOGRAPHY },
      powers: {
        ALPHA: {
          color: '#2563eb',
          fillColor: '#60a5fa',
          borderColor: '#1d4ed8',
          lightBg: 'rgba(37, 99, 235, 0.16)',
        },
        OMEGA: {
          color: '#dc2626',
          fillColor: '#f87171',
          borderColor: '#b91c1c',
          lightBg: 'rgba(220, 38, 38, 0.16)',
        },
      },
      provinces: generated.provinceStyles,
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

/** 3-power, 14-province Aegean starter template with land, coasts, seas, and impassable mountains. */
export function createAegeanStarterDraft(id?: string): StudioDraft {
  const mapId = id ?? `aegean_${makeBlankSuffix()}`;
  const viewBox = { x: 0, y: 0, width: 960, height: 680 };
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
  const generated = generateBordersFromGraph(
    nodes,
    nodePositions,
    {},
    viewBox,
    {
      style: 'dual',
      smoothing: 2,
      organicJitter: 0.18,
      coastRoughness: 0.6,
      inlandMeander: 0.35,
      curveSmoothing: 1,
      straightSeaLanes: true,
      seed: 42,
      autoPlaceAnchors: true,
    },
    edges,
  );
  return {
    manifest: {
      schemaVersion: 1,
      id: mapId,
      version: '1.0.0',
      name: 'Aegean 431 BC',
      viewBox,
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
    geometry: generated.geometry,
    style: {
      theme: { ...DEFAULT_THEME },
      typography: { ...DEFAULT_TYPOGRAPHY },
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
      provinces: generated.provinceStyles,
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

/** Hydrate a `StudioDraft` from a fetched `StudioMapDetailResponse` (or cloned template). */
export function buildDraftFromBundle(
  detail: StudioMapDetailResponse,
  options: { cloneAsId?: string; cloneName?: string } = {},
): StudioDraft {
  const nodePositions: Record<string, Point> = {};
  const cx = detail.manifest.viewBox.x + detail.manifest.viewBox.width / 2;
  const cy = detail.manifest.viewBox.y + detail.manifest.viewBox.height / 2;

  for (const pid of Object.keys(detail.nodes.provinces)) {
    const pStyle: ProvinceStyle | undefined = detail.style.provinces[pid];
    if (pStyle?.unit) {
      nodePositions[pid] = { x: pStyle.unit[0], y: pStyle.unit[1] };
      continue;
    }
    const pts = parsePolygonPath(detail.geometry.provinces[pid]?.path ?? '');
    if (pts.length > 0) {
      const sum = pts.reduce(
        (acc, pt) => ({ x: acc.x + pt.x, y: acc.y + pt.y }),
        { x: 0, y: 0 },
      );
      nodePositions[pid] = {
        x: Math.round(sum.x / pts.length),
        y: Math.round(sum.y / pts.length),
      };
    } else {
      nodePositions[pid] = { x: cx, y: cy };
    }
  }

  const isClone = Boolean(options.cloneAsId);
  return {
    manifest: {
      ...detail.manifest,
      id: options.cloneAsId ?? detail.manifest.id,
      name:
        options.cloneName ??
        (isClone ? `${detail.manifest.name} (Copy)` : detail.manifest.name),
    },
    nodes: detail.nodes,
    geometry: detail.geometry,
    style: detail.style,
    openings: detail.openings ?? { openings: [] },
    nodePositions,
    edges: edgesFromNodeLayer(detail.nodes),
    meta: isClone
      ? { authorId: null, isPublic: false, isBundled: false, updatedAt: null }
      : detail.meta,
    isNewUnsaved: isClone,
  };
}
