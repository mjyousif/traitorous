import { syncAutoCoastTags } from './splitCoasts';
import type { BorderGenOptions, StudioDraft } from './studioTypes';
import { buildLockedSilhouetteBorders } from './worldCrop/lockedSilhouetteBorders';

/**
 * Redraws every province inside the draft's cropped coastline, which stays exact. A draft with
 * no coastline is returned as it is.
 */
export function regenerateDraftBorders(
  draft: StudioDraft,
  options: BorderGenOptions,
): StudioDraft {
  if (!draft.lockedSilhouette?.landPolygons.length) return draft;
  const nodes = Object.values(draft.nodes.provinces)
    .filter((p) => Boolean(draft.nodePositions[p.id]))
    .map((p) => ({
      id: p.id,
      x: draft.nodePositions[p.id].x,
      y: draft.nodePositions[p.id].y,
      type:
        p.type === 'SEA'
          ? ('sea' as const)
          : p.type === 'IMPASSABLE'
            ? ('impassable' as const)
            : ('land' as const),
      isSupplyCenter: p.isSupplyCenter,
      coasts: p.coasts,
      fleetAdj: p.fleetAdj,
    }));
  const built = buildLockedSilhouetteBorders(
    draft.manifest.viewBox,
    draft.lockedSilhouette,
    nodes,
    draft.style.provinces,
    options,
    draft.edges,
    draft.nodePositions,
  );
  return {
    ...draft,
    geometry: { ...draft.geometry, ...built.geometry },
    style: {
      ...draft.style,
      provinces: built.provinceStyles,
      coastTags: syncAutoCoastTags(
        draft.style.coastTags,
        draft.nodes.provinces,
        built.provinceStyles,
      ),
    },
  };
}
