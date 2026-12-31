import { apiFetch, readErrorDetail } from '../../../lib/api';
import { invalidateMapPack } from '../../../map/mapPackStore';
import { syncNodeLayerFromEdges } from '../../../utils/studio/planarGraph';
import type {
  MapValidationReport,
  StudioDraft,
  StudioMapDetailResponse,
} from '../../../utils/studio/studioTypes';

export function buildStudioBundlePayload(draft: StudioDraft) {
  const syncedNodes = {
    ...draft.nodes,
    provinces: syncNodeLayerFromEdges(draft.nodes.provinces, draft.edges),
  };
  return {
    manifest: draft.manifest,
    nodes: syncedNodes,
    geometry: draft.geometry,
    style: draft.style,
    openings: draft.openings,
  };
}

export async function persistStudioDraft(
  target: StudioDraft,
): Promise<StudioDraft> {
  const isCreate = target.isNewUnsaved;
  const res = await apiFetch(
    isCreate
      ? '/studio/maps'
      : `/studio/maps/${encodeURIComponent(target.manifest.id)}`,
    {
      method: isCreate ? 'POST' : 'PUT',
      json: buildStudioBundlePayload(target),
    },
  );
  if (!res.ok) {
    throw new Error(await readErrorDetail(res, 'Failed to save draft.'));
  }
  const saved = (await res.json()) as StudioMapDetailResponse;
  invalidateMapPack(saved.manifest.id);
  return {
    ...target,
    manifest: saved.manifest,
    nodes: saved.nodes,
    geometry: saved.geometry,
    style: saved.style,
    openings: saved.openings ?? { openings: [] },
    meta: saved.meta,
    isNewUnsaved: false,
  };
}

export async function validateStudioDraft(
  draft: StudioDraft,
): Promise<MapValidationReport> {
  const res = await apiFetch('/studio/maps/validate', {
    method: 'POST',
    json: buildStudioBundlePayload(draft),
  });
  if (!res.ok) {
    throw new Error(await readErrorDetail(res, 'Validation request failed.'));
  }
  return (await res.json()) as MapValidationReport;
}
