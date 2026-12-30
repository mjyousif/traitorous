import { API_BASE } from '../../../lib/apiBase';
import { needsProceduralSkinArt } from '../../../map/autoMapSkins';
import { buildLoadedMapPack } from '../../../map/buildMapLayout';
import { designedFlagAsset } from '../../../map/flagSvg';
import { applySkinStyle, resolveSkin } from '../../../map/mapSkins';
import type { ProceduralSkinArtSet } from '../../../map/studioSkinBaker';
import type { Power } from '../../../types/diplomacy';
import type {
  ArtLayerRef,
  LoadedArtAsset,
  LoadedFlagAsset,
  LoadedMapPack,
} from '../../../types/mapPack';
import type { StudioDraft } from '../../../utils/studio/studioTypes';

function resolvePreviewUrl(mapId: string, asset: string): string {
  if (/^(?:https?:|data:|blob:)/i.test(asset) || asset.startsWith('/api/')) {
    if (asset.startsWith('/api/')) {
      return `${API_BASE.replace(/\/api\/?$/, '')}${asset}`;
    }
    return asset;
  }
  const rel = asset.replace(/^\/+/, '').replace(/^art\//, '');
  return `${API_BASE.replace(/\/api\/?$/, '')}/api/maps/${mapId}/art/${rel}`;
}

function refToPreviewAsset(
  mapId: string,
  ref: ArtLayerRef | undefined,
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

  const url = resolvePreviewUrl(mapId, ref.asset);
  return alignment ? { kind: 'image', url, alignment } : { kind: 'image', url };
}

/** The draft as a loaded map pack. Art saved with older maps is shown as pictures. */
export function buildStudioPreviewPack(
  draft: StudioDraft,
  previewSkinId?: string | null,
  proceduralArt?: ProceduralSkinArtSet | null,
): LoadedMapPack {
  const mapId = draft.manifest.id;
  const skin = resolveSkin(draft.manifest, previewSkinId);
  const style = applySkinStyle(draft.style, skin);
  const flags = {} as Record<Power, LoadedFlagAsset>;
  for (const { id } of draft.nodes.powers) {
    const pStyle = style.powers[id];
    const flag = pStyle?.flagDesign
      ? designedFlagAsset(pStyle.flagDesign)
      : refToPreviewAsset(mapId, pStyle?.flag);
    if (flag) flags[id] = flag;
  }
  const { defs, background, foreground } = draft.manifest.layers.art;
  const useProc = needsProceduralSkinArt(skin, draft.manifest.layers.art);
  return {
    ...buildLoadedMapPack({
      manifest: draft.manifest,
      nodes: draft.nodes,
      geometry: draft.geometry,
      style,
      art: {
        defs: refToPreviewAsset(mapId, defs),
        background:
          (useProc && proceduralArt?.background) ||
          refToPreviewAsset(mapId, background),
        foreground:
          (useProc && proceduralArt?.foreground) ||
          refToPreviewAsset(mapId, foreground),
        ...(useProc && proceduralArt?.light
          ? { light: proceduralArt.light }
          : {}),
        ...(useProc && proceduralArt?.borders
          ? { borders: proceduralArt.borders }
          : {}),
      },
      flags,
      openings: draft.openings,
    }),
    activeSkin: skin?.id ?? null,
    packStyle: draft.style,
  };
}
