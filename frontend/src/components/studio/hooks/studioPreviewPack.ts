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

export function refToPreviewAsset(
  mapId: string,
  ref: ArtLayerRef | undefined,
  inlineSvgs: Record<string, string>,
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
  const url = resolvePreviewUrl(mapId, ref.asset);
  return alignment ? { kind: 'image', url, alignment } : { kind: 'image', url };
}

export function buildStudioPreviewPack(
  draft: StudioDraft,
  inlineSvgs: Record<string, string>,
): LoadedMapPack {
  const flags = {} as Record<Power, LoadedFlagAsset>;
  for (const pwr of draft.nodes.powers) {
    const flagRef = draft.style.powers[pwr.id]?.flag;
    const asset = refToPreviewAsset(draft.manifest.id, flagRef, inlineSvgs);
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
      ),
      background: refToPreviewAsset(
        draft.manifest.id,
        draft.manifest.layers.art.background,
        inlineSvgs,
      ),
      foreground: refToPreviewAsset(
        draft.manifest.id,
        draft.manifest.layers.art.foreground,
        inlineSvgs,
      ),
    },
    flags,
    openings: draft.openings,
  });
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result ?? '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}
