import { API_BASE } from '../../../lib/apiBase';
import { buildLoadedMapPack } from '../../../map/buildMapLayout';
import type { Power } from '../../../types/diplomacy';
import type {
  ArtLayerRef,
  LoadedArtAsset,
  LoadedFlagAsset,
  LoadedMapPack,
} from '../../../types/mapPack';
import type { StudioDraft } from '../../../utils/studio/studioTypes';

export function resolvePreviewUrl(mapId: string, asset: string): string {
  if (/^(?:https?:|data:|blob:)/i.test(asset) || asset.startsWith('/api/')) {
    if (asset.startsWith('/api/')) {
      return `${API_BASE.replace(/\/api\/?$/, '')}${asset}`;
    }
    return asset;
  }
  const rel = asset.replace(/^\/+/, '').replace(/^art\//, '');
  return `${API_BASE.replace(/\/api\/?$/, '')}/api/maps/${mapId}/art/${rel}`;
}

/** `version` marks a re-upload to the same path, so the preview fetches it again. */
function withUploadVersion(url: string, version: number | undefined): string {
  if (!version || /^(?:data:|blob:)/i.test(url)) return url;
  return `${url}${url.includes('?') ? '&' : '?'}upload=${version}`;
}

export function refToPreviewAsset(
  mapId: string,
  ref: ArtLayerRef | undefined,
  inlineSvgs: Record<string, string>,
  uploadVersions: Record<string, number> = {},
): LoadedArtAsset | undefined {
  if (!ref) return undefined;
  const alignment =
    ref.offsetX ||
    ref.offsetY ||
    (ref.scale !== undefined && ref.scale !== 1) ||
    (ref.opacity !== undefined && ref.opacity !== 1) ||
    ref.blendMode
      ? {
          ...(ref.offsetX ? { offsetX: ref.offsetX } : {}),
          ...(ref.offsetY ? { offsetY: ref.offsetY } : {}),
          ...(ref.scale !== undefined && ref.scale !== 1
            ? { scale: ref.scale }
            : {}),
          ...(ref.opacity !== undefined && ref.opacity !== 1
            ? { opacity: ref.opacity }
            : {}),
          ...(ref.blendMode ? { blendMode: ref.blendMode } : {}),
        }
      : undefined;

  const inlineSvg = inlineSvgs[ref.asset];
  if (ref.kind === 'svg' && inlineSvg) {
    return alignment
      ? { kind: 'svg', svg: inlineSvg, alignment }
      : { kind: 'svg', svg: inlineSvg };
  }
  const url = withUploadVersion(
    resolvePreviewUrl(mapId, ref.asset),
    uploadVersions[ref.asset],
  );
  return alignment ? { kind: 'image', url, alignment } : { kind: 'image', url };
}

export function buildStudioPreviewPack(
  draft: StudioDraft,
  inlineSvgs: Record<string, string>,
  uploadVersions: Record<string, number> = {},
): LoadedMapPack {
  const flags = {} as Record<Power, LoadedFlagAsset>;
  for (const pwr of draft.nodes.powers) {
    const flagRef = draft.style.powers[pwr.id]?.flag;
    const asset = refToPreviewAsset(
      draft.manifest.id,
      flagRef,
      inlineSvgs,
      uploadVersions,
    );
    if (asset) flags[pwr.id] = asset;
  }
  return buildLoadedMapPack({
    manifest: draft.manifest,
    nodes: draft.nodes,
    geometry: draft.geometry,
    style: draft.style,
    art: {
      defs: refToPreviewAsset(
        draft.manifest.id,
        draft.manifest.layers.art.defs,
        inlineSvgs,
        uploadVersions,
      ),
      background: refToPreviewAsset(
        draft.manifest.id,
        draft.manifest.layers.art.background,
        inlineSvgs,
        uploadVersions,
      ),
      foreground: refToPreviewAsset(
        draft.manifest.id,
        draft.manifest.layers.art.foreground,
        inlineSvgs,
        uploadVersions,
      ),
    },
    flags,
    openings: draft.openings,
  });
}
