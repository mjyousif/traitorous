import type { Point } from '../../types/mapPack';
import { syncAutoCoastTags } from './splitCoasts';
import type { StudioDraft } from './studioTypes';

export function nextProvinceCode(
  existing: Record<string, unknown>,
  prefix = 'P',
): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let i = 0; i < 26 * 26; i++) {
    const a = letters[Math.floor(i / 26)];
    const b = letters[i % 26];
    const code = `${prefix}${a}${b}`;
    if (!existing[code]) return code;
  }
  return `P${Date.now().toString(36).slice(-2).toUpperCase()}`;
}

export function addProvinceToDraft(
  prev: StudioDraft,
  id: string,
  pt: Point,
  type: 'LAND' | 'SEA' | 'IMPASSABLE',
): StudioDraft {
  const vb = prev.manifest.viewBox;
  const x = Math.max(vb.x + 12, Math.min(vb.x + vb.width - 12, pt.x));
  const y = Math.max(vb.y + 12, Math.min(vb.y + vb.height - 12, pt.y));
  const poly = `M${x - 36},${y - 26} L${x + 36},${y - 26} L${x + 36},${y + 26} L${x - 36},${y + 26} Z`;
  const newImpassable =
    type === 'IMPASSABLE'
      ? [
          ...prev.geometry.impassableShapes,
          { id: `impassable_${id}`, kind: 'path' as const, geometry: poly },
        ]
      : prev.geometry.impassableShapes;
  return {
    ...prev,
    nodes: {
      ...prev.nodes,
      provinces: {
        ...prev.nodes.provinces,
        [id]: {
          id,
          name:
            type === 'SEA'
              ? `Sea ${id}`
              : type === 'IMPASSABLE'
                ? `Peak ${id}`
                : `Province ${id}`,
          type,
          isSupplyCenter: false,
          homePower: null,
          coasts: [],
          armyAdj: [],
          fleetAdj: {},
        },
      },
    },
    geometry: {
      ...prev.geometry,
      provinces: { ...prev.geometry.provinces, [id]: { path: poly } },
      impassableShapes: newImpassable,
    },
    style: {
      ...prev.style,
      provinces: {
        ...prev.style.provinces,
        [id]: {
          unit: [x, y],
          name: { x, y: y + 18, angle: 0, size: type === 'SEA' ? 11 : 12 },
        },
      },
    },
    nodePositions: { ...prev.nodePositions, [id]: { x, y } },
  };
}

export function removeProvinceFromDraft(
  prev: StudioDraft,
  provinceId: string,
): StudioDraft {
  const nextProvs = { ...prev.nodes.provinces };
  delete nextProvs[provinceId];
  const nextPos = { ...prev.nodePositions };
  delete nextPos[provinceId];
  const nextGeomProvs = { ...prev.geometry.provinces };
  delete nextGeomProvs[provinceId];
  const nextStyleProvs = { ...prev.style.provinces };
  delete nextStyleProvs[provinceId];
  return {
    ...prev,
    nodes: {
      ...prev.nodes,
      provinces: nextProvs,
      startingUnits: prev.nodes.startingUnits.filter(
        (u) => u.province !== provinceId,
      ),
    },
    geometry: {
      ...prev.geometry,
      provinces: nextGeomProvs,
      impassableShapes: prev.geometry.impassableShapes.filter(
        (s) => s.id !== `impassable_${provinceId}`,
      ),
    },
    style: {
      ...prev.style,
      provinces: nextStyleProvs,
      coastTags: syncAutoCoastTags(
        prev.style.coastTags,
        nextProvs,
        nextStyleProvs,
      ),
    },
    nodePositions: nextPos,
    edges: prev.edges.filter(
      (e) => e.from !== provinceId && e.to !== provinceId,
    ),
  };
}

export function renameProvinceInDraft(
  prev: StudioDraft,
  oldId: string,
  newId: string,
): StudioDraft {
  const prov = prev.nodes.provinces[oldId];
  if (!prov) return prev;
  const nextProvs = { ...prev.nodes.provinces };
  delete nextProvs[oldId];
  nextProvs[newId] = { ...prov, id: newId };

  const nextPos = { ...prev.nodePositions };
  nextPos[newId] = nextPos[oldId];
  delete nextPos[oldId];

  const nextGeomProvs = { ...prev.geometry.provinces };
  if (nextGeomProvs[oldId]) {
    nextGeomProvs[newId] = nextGeomProvs[oldId];
    delete nextGeomProvs[oldId];
  }

  const nextStyleProvs = { ...prev.style.provinces };
  if (nextStyleProvs[oldId]) {
    nextStyleProvs[newId] = nextStyleProvs[oldId];
    delete nextStyleProvs[oldId];
  }

  return {
    ...prev,
    nodes: {
      ...prev.nodes,
      provinces: nextProvs,
      startingUnits: prev.nodes.startingUnits.map((u) =>
        u.province === oldId ? { ...u, province: newId } : u,
      ),
    },
    geometry: {
      ...prev.geometry,
      provinces: nextGeomProvs,
      impassableShapes: prev.geometry.impassableShapes.map((s) =>
        s.id === `impassable_${oldId}`
          ? { ...s, id: `impassable_${newId}` }
          : s,
      ),
    },
    style: {
      ...prev.style,
      provinces: nextStyleProvs,
      coastTags: syncAutoCoastTags(
        prev.style.coastTags,
        nextProvs,
        nextStyleProvs,
      ),
    },
    nodePositions: nextPos,
    edges: prev.edges.map((e) => ({
      ...e,
      from: e.from === oldId ? newId : e.from,
      to: e.to === oldId ? newId : e.to,
    })),
  };
}

export function updateProvinceInDraft(
  prev: StudioDraft,
  provinceId: string,
  patch:
    | Partial<StudioDraft['nodes']['provinces'][string]>
    | ((
        prov: StudioDraft['nodes']['provinces'][string],
      ) => Partial<StudioDraft['nodes']['provinces'][string]>),
): StudioDraft {
  const existing = prev.nodes.provinces[provinceId];
  if (!existing) return prev;
  const resolved = typeof patch === 'function' ? patch(existing) : patch;
  return {
    ...prev,
    nodes: {
      ...prev.nodes,
      provinces: {
        ...prev.nodes.provinces,
        [provinceId]: { ...existing, ...resolved },
      },
    },
  };
}

export function applyMarkerPositionInDraft(
  prev: StudioDraft,
  provinceId: string,
  marker: 'unit' | 'star' | 'dislodged' | 'name',
  pt: Point,
): StudioDraft {
  const pStyle = prev.style.provinces[provinceId];
  if (!pStyle) return prev;
  const nextStyle = { ...pStyle };
  if (marker === 'unit') nextStyle.unit = [pt.x, pt.y];
  else if (marker === 'star') nextStyle.star = [pt.x, pt.y];
  else if (marker === 'dislodged') nextStyle.dislodged = [pt.x, pt.y];
  else if (marker === 'name' && pStyle.name) {
    nextStyle.name = { ...pStyle.name, x: pt.x, y: pt.y };
  }
  return {
    ...prev,
    style: {
      ...prev.style,
      provinces: { ...prev.style.provinces, [provinceId]: nextStyle },
    },
  };
}
