import type {
  GeometryLayer,
  LoadedArtAsset,
  MapManifest,
  NodeLayer,
} from '../types/mapPack';
import type { AutoSkinId } from './autoMapSkins';
import { cleanSvg } from './cleanSvg';
import {
  buildProceduralBordersSvg,
  buildProceduralForegroundSvg,
} from './proceduralSkinBorders';
import { bakeProceduralRasterArt } from './proceduralSkinCanvas';
import { markPreSplitAsset, splitLongStrokes } from './splitLongStrokes';

export interface ProceduralSkinArtSet {
  background?: LoadedArtAsset;
  light?: LoadedArtAsset;
  borders?: LoadedArtAsset;
  foreground?: LoadedArtAsset;
}

const cache = new Map<string, ProceduralSkinArtSet>();
const inFlight = new Map<string, Promise<ProceduralSkinArtSet>>();

function revokeArtUrls(set: ProceduralSkinArtSet): void {
  for (const asset of [set.background, set.light]) {
    if (asset?.kind === 'image' && asset.url.startsWith('blob:')) {
      URL.revokeObjectURL(asset.url);
    }
  }
}

/**
 * Synthesizes and caches procedural art slots (`background`, `light`, `borders`, `foreground`)
 * for a Map Studio skin. Pure vector SVG slots are always produced; raster `background`/`light`
 * slots are omitted gracefully if the environment lacks a 2D canvas (e.g. jsdom tests).
 */
export async function synthesizeProceduralSkinArt(
  skinId: Exclude<AutoSkinId, 'classic'>,
  manifest: MapManifest,
  nodes: NodeLayer,
  geometry: GeometryLayer,
  cacheKey: string,
): Promise<ProceduralSkinArtSet> {
  const existing = cache.get(cacheKey);
  if (existing) return existing;
  const pending = inFlight.get(cacheKey);
  if (pending) return pending;

  const task = (async () => {
    const vb = manifest.viewBox;
    const rawFg = buildProceduralForegroundSvg(skinId, nodes, geometry, vb);
    const foreground: LoadedArtAsset = {
      kind: 'svg',
      svg: splitLongStrokes(cleanSvg(rawFg)),
    };
    markPreSplitAsset(foreground);

    const isTable = skinId === 'table' || skinId === 'table-light';
    const borders: LoadedArtAsset | undefined = isTable
      ? {
          kind: 'svg',
          svg: buildProceduralBordersSvg(nodes, geometry, vb),
        }
      : undefined;

    const raster = await bakeProceduralRasterArt(skinId, nodes, geometry, vb);
    const set: ProceduralSkinArtSet = {
      ...(raster.backgroundUrl
        ? { background: { kind: 'image', url: raster.backgroundUrl } }
        : {}),
      ...(isTable && raster.lightUrl
        ? { light: { kind: 'image', url: raster.lightUrl } }
        : {}),
      ...(borders ? { borders } : {}),
      foreground,
    };
    cache.set(cacheKey, set);
    return set;
  })();

  inFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inFlight.delete(cacheKey);
  }
}

/** Releases one cached procedural skin art entry and revokes its blob URLs. */
export function deleteProceduralSkinCacheKey(cacheKey: string): void {
  const existing = cache.get(cacheKey);
  if (existing) {
    revokeArtUrls(existing);
    cache.delete(cacheKey);
  }
  inFlight.delete(cacheKey);
}

/** Releases cached procedural skin art (and revokes blob URLs) for one map or all maps. */
export function clearProceduralSkinCache(mapId?: string): void {
  if (!mapId) {
    for (const set of cache.values()) revokeArtUrls(set);
    cache.clear();
    inFlight.clear();
    return;
  }
  const prefix = `${mapId}:`;
  for (const [key, set] of [...cache.entries()]) {
    if (key === mapId || key.startsWith(prefix)) {
      revokeArtUrls(set);
      cache.delete(key);
    }
  }
  for (const key of [...inFlight.keys()]) {
    if (key === mapId || key.startsWith(prefix)) {
      inFlight.delete(key);
    }
  }
}
