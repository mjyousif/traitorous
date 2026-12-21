import type { MapManifest, NodeLayer } from '../../types/mapPack';
import { syncNodeLayerFromEdges } from './planarGraph';
import type { StudioDraft } from './studioTypes';

/**
 * Canonical rules fingerprint matching backend `compute_map_rules_hash` fields.
 * Used for instant client-side lock feedback; the server SHA-256 check is authoritative.
 */
export function computeStudioRulesKey(
  manifest: MapManifest,
  nodes: NodeLayer,
): string {
  const powers = [...nodes.powers]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => ({
      id: p.id,
      name: p.name,
      shortName: p.shortName,
      adjective: p.adjective,
    }));

  const provinces = Object.keys(nodes.provinces)
    .sort()
    .map((pid) => {
      const prov = nodes.provinces[pid];
      const fleetAdj = Object.keys(prov.fleetAdj)
        .sort()
        .map((k) => [k, [...(prov.fleetAdj[k] ?? [])].sort()] as const);
      return {
        id: prov.id,
        name: prov.name,
        type: prov.type,
        isSupplyCenter: prov.isSupplyCenter,
        homePower: prov.homePower,
        coasts: [...prov.coasts].sort(),
        armyAdj: [...prov.armyAdj].sort(),
        fleetAdj,
      };
    });

  const startingUnits = [...nodes.startingUnits]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((u) => ({
      id: u.id,
      power: u.power,
      unitType: u.unitType,
      province: u.province,
      coast: u.coast ?? null,
    }));

  return JSON.stringify({
    victoryCenters: manifest.victoryCenters,
    startSeason: manifest.startSeason,
    startYear: manifest.startYear,
    powers,
    provinces,
    startingUnits,
  });
}

export function computeDraftRulesKey(draft: StudioDraft): string {
  const syncedNodes: NodeLayer = {
    ...draft.nodes,
    provinces: syncNodeLayerFromEdges(draft.nodes.provinces, draft.edges),
  };
  return computeStudioRulesKey(draft.manifest, syncedNodes);
}

/** Suggests the next free `<base>_vN` map ID within the 64-char limit. */
export function suggestForkMapId(
  mapId: string,
  existingIds: Set<string>,
): string {
  const match = mapId.match(/^(.*)_v(\d+)$/);
  const base = match ? match[1] : mapId;
  let version = match ? Number(match[2]) + 1 : 2;
  for (let i = 0; i < 100; i += 1) {
    const suffix = `_v${version}`;
    const candidate = `${base.slice(0, 64 - suffix.length)}${suffix}`;
    if (!existingIds.has(candidate)) {
      return candidate;
    }
    version += 1;
  }
  return `${base.slice(0, 56)}_v${Date.now().toString(36).slice(-6)}`;
}

/** Clones a locked draft (including unsaved edits) into a new unsaved private draft. */
export function forkDraftAsNewVersion(
  draft: StudioDraft,
  existingIds: Set<string>,
): StudioDraft {
  const nextId = suggestForkMapId(draft.manifest.id, existingIds);
  const vMatch = nextId.match(/_v(\d+)$/);
  const nextVersionLabel = vMatch ? `v${vMatch[1]}` : 'v2';
  const baseName = draft.manifest.name.replace(/\s+\(v\d+\)$/, '');
  return {
    ...draft,
    manifest: {
      ...draft.manifest,
      id: nextId,
      name: `${baseName} (${nextVersionLabel})`,
      version: vMatch ? `${vMatch[1]}.0.0` : draft.manifest.version,
    },
    meta: {
      authorId: null,
      isPublic: false,
      isBundled: false,
      updatedAt: null,
      rulesLocked: false,
    },
    isNewUnsaved: true,
  };
}
