import {
  DEFAULT_STUDIO_THEME,
  DEFAULT_STUDIO_TYPOGRAPHY,
  type StudioDraft,
} from './studioTypes';

function makeSuffix(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  }
  return (
    Math.random().toString(36).slice(2, 6) +
    Math.random().toString(36).slice(2, 6)
  );
}

/** Truly empty scratch canvas (0 powers, 0 provinces, 0 edges, 0 units). */
export function createEmptyScratchDraft(id?: string): StudioDraft {
  const mapId = id ?? `scratch_${makeSuffix()}`;
  return {
    manifest: {
      schemaVersion: 1,
      id: mapId,
      version: '1.0.0',
      name: 'Untitled Custom Map',
      viewBox: { x: 0, y: 0, width: 960, height: 680 },
      victoryCenters: 2,
      startSeason: 'Spring',
      startYear: 1901,
      layers: {
        nodes: 'nodes.json',
        geometry: 'geometry.json',
        style: 'style.json',
        art: {},
      },
    },
    nodes: {
      powers: [],
      provinces: {},
      startingUnits: [],
    },
    geometry: { provinces: {}, impassableShapes: [] },
    style: {
      theme: { ...DEFAULT_STUDIO_THEME },
      typography: { ...DEFAULT_STUDIO_TYPOGRAPHY },
      powers: {},
      provinces: {},
      coastTags: [],
    },
    openings: { openings: [] },
    nodePositions: {},
    edges: [],
    meta: {
      authorId: null,
      isPublic: false,
      isBundled: false,
      updatedAt: null,
    },
    isNewUnsaved: true,
  };
}
