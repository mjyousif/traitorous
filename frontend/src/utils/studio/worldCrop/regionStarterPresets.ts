import type { FlagDesign } from '../../../types/mapPack';
import { normalizeProjectedCoords } from './geoProject';
import { EUROPE_STARTER_KITS } from './regionStarterPresetsData';
import { WORLD_STARTER_KITS } from './regionStarterPresetsWorld';
import type { CroppedSilhouette, SilhouetteNode } from './types';

const ALL_STARTER_KITS = [...EUROPE_STARTER_KITS, ...WORLD_STARTER_KITS];

export interface PresetPowerDef {
  id: string;
  name: string;
  shortName: string;
  adjective: string;
  color: string;
  flagDesign: FlagDesign;
}

export interface PresetProvinceDef {
  id: string;
  name: string;
  lon: number;
  lat: number;
  type: 'land' | 'sea' | 'impassable';
  isSupplyCenter?: boolean;
  homePower?: string;
  startUnit?: 'A' | 'F';
  startCoast?: string;
  coasts?: string[];
}

export interface RegionStarterKit {
  presetId: string;
  powers: PresetPowerDef[];
  provinces: PresetProvinceDef[];
}

export function findRegionStarterKit(
  presetId: string,
): RegionStarterKit | undefined {
  return ALL_STARTER_KITS.find((k) => k.presetId === presetId);
}

/** Projects a preset's starter provinces into the cropped silhouette's `viewBox`. */
export function buildStarterNodesForPreset(
  presetId: string,
  silhouette: CroppedSilhouette,
): SilhouetteNode[] {
  const starter = findRegionStarterKit(presetId);
  if (!starter) return [];
  const { toViewBox } = normalizeProjectedCoords(
    silhouette.bbox,
    silhouette.projection,
    silhouette.viewBox,
    0,
  );
  const margin = 12;
  const vb = silhouette.viewBox;
  return starter.provinces.map((p) => {
    const pt = toViewBox([p.lon, p.lat]);
    const x = Math.round(
      Math.max(vb.x + margin, Math.min(vb.x + vb.width - margin, pt.x)),
    );
    const y = Math.round(
      Math.max(vb.y + margin, Math.min(vb.y + vb.height - margin, pt.y)),
    );
    return {
      id: p.id,
      name: p.name,
      x,
      y,
      type: p.type,
      is_supply_center: p.type === 'land' && Boolean(p.isSupplyCenter),
      ...(p.homePower ? { homePower: p.homePower } : {}),
      ...(p.startUnit ? { startUnit: p.startUnit } : {}),
      ...(p.startCoast ? { startCoast: p.startCoast } : {}),
      ...(p.coasts?.length ? { coasts: [...p.coasts] } : {}),
      manualTypeOverride: true,
    };
  });
}
