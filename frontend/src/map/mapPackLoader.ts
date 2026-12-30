import { API_BASE } from '../lib/apiBase';
import type { Power } from '../types/diplomacy';
import type {
  ArtLayerAlignment,
  ArtLayerRef,
  GeometryLayer,
  LoadedArtAsset,
  LoadedFlagAsset,
  LoadedMapPack,
  MapManifest,
  NodeLayer,
  OpeningsLayer,
  StyleLayer,
} from '../types/mapPack';
import {
  type AutoSkinId,
  ensureAutoSkinsOnManifest,
  needsProceduralSkinArt,
} from './autoMapSkins';
import { buildLoadedMapPack } from './buildMapLayout';
import { cleanSvg } from './cleanSvg';
import { designedFlagAsset } from './flagSvg';
import { applySkinArt, applySkinStyle, resolveSkin } from './mapSkins';
import { markPreSplitAsset, splitLongStrokes } from './splitLongStrokes';
import {
  clearProceduralSkinCache,
  synthesizeProceduralSkinArt,
} from './studioSkinBaker';

export const DEFAULT_MAP_ID = 'europe_1901';

// Keyed by map id and the look asked for (`packKey`), so switching back is instant.
const packCache = new Map<string, LoadedMapPack>();
const inFlight = new Map<string, Promise<LoadedMapPack>>();

function packKey(mapId: string, look: string | null | undefined): string {
  return `${mapId}:${look ?? ''}`;
}

function deleteMapEntries<T>(cache: Map<string, T>, mapId: string): void {
  for (const key of [...cache.keys()]) {
    if (key.split(':')[0] === mapId) cache.delete(key);
  }
}

/** Resolve a backend-relative or absolute resource URL against `API_BASE`. */
function resolveResourceUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const apiOrigin = API_BASE.replace(/\/api\/?$/, '');
  if (pathOrUrl.startsWith('/api/')) {
    return `${apiOrigin}${pathOrUrl}`;
  }
  return pathOrUrl;
}

/**
 * The pack's version, which the server puts on every layer URL as `?v=`. Every resource of a
 * pack shares it, and a URL naming the current one is cached for good (#586).
 */
function packVersion(manifest: MapManifest): string | null {
  return new URL(manifest.layers.nodes, 'http://pack.invalid').searchParams.get(
    'v',
  );
}

/**
 * Resolve an art/flag asset ref relative to the map's `/api/maps/<id>/art/...` route. A path
 * the server did not resolve (a flag in `style.json`) gets the pack's `version` added.
 */
function resolveArtUrl(
  mapId: string,
  asset: string,
  version: string | null,
): string {
  if (/^https?:\/\//i.test(asset) || asset.startsWith('/api/')) {
    return resolveResourceUrl(asset);
  }
  const rel = asset.replace(/^\/+/, '').replace(/^art\//, '');
  const query = version ? `?v=${encodeURIComponent(version)}` : '';
  return resolveResourceUrl(`/api/maps/${mapId}/art/${rel}${query}`);
}

type PackFetch = (url: string, init?: RequestInit) => Promise<Response>;

// Stored on `globalThis` so Vite HMR does not reset the authenticated fetch wrapper
// without statically importing `lib/supabase` (which breaks unit tests that mock it).
const PACK_FETCH_KEY = Symbol.for('traitorous.packFetch');
const packFetchStore = globalThis as unknown as Record<symbol, PackFetch>;
packFetchStore[PACK_FETCH_KEY] ??= (url, init) => fetch(url, init);

/** Registers the authenticated `fetch` wrapper used for non-default map packs. */
export function setPackFetch(fn: PackFetch): void {
  packFetchStore[PACK_FETCH_KEY] = fn;
}

async function fetchPackResource(
  url: string,
  mapId: string,
): Promise<Response> {
  // Public default pack needs no auth header; skipping it lets `<link rel="preload">` hit.
  if (mapId === DEFAULT_MAP_ID) {
    return fetch(url, { credentials: 'same-origin' });
  }
  return packFetchStore[PACK_FETCH_KEY](url);
}

async function fetchJson<T>(url: string, mapId: string = ''): Promise<T> {
  const res = await fetchPackResource(url, mapId);
  if (!res.ok) {
    throw new Error(`Failed to fetch map resource (${res.status}): ${url}`);
  }
  return (await res.json()) as T;
}

async function fetchText(url: string, mapId: string = ''): Promise<string> {
  const res = await fetchPackResource(url, mapId);
  if (!res.ok) {
    throw new Error(`Failed to fetch map asset (${res.status}): ${url}`);
  }
  return await res.text();
}

function extractAlignment(ref: ArtLayerRef): ArtLayerAlignment | undefined {
  const alignment: ArtLayerAlignment = {};
  if (typeof ref.offsetX === 'number' && ref.offsetX !== 0) {
    alignment.offsetX = ref.offsetX;
  }
  if (typeof ref.offsetY === 'number' && ref.offsetY !== 0) {
    alignment.offsetY = ref.offsetY;
  }
  if (typeof ref.scale === 'number' && ref.scale !== 1) {
    alignment.scale = ref.scale;
  }
  if (typeof ref.opacity === 'number' && ref.opacity !== 1) {
    alignment.opacity = ref.opacity;
  }
  if (ref.blendMode) {
    alignment.blendMode = ref.blendMode;
  }
  return Object.keys(alignment).length > 0 ? alignment : undefined;
}

async function loadArtAsset(
  mapId: string,
  ref: ArtLayerRef | undefined,
  version: string | null,
  splitStrokes = false,
): Promise<LoadedArtAsset | undefined> {
  if (!ref) return undefined;
  const url = resolveArtUrl(mapId, ref.asset, version);
  const alignment = extractAlignment(ref);
  if (ref.kind === 'image') {
    const { tileSize } = ref;
    return {
      kind: 'image',
      url,
      ...(alignment && { alignment }),
      ...(tileSize && { tileSize }),
    };
  }
  const rawSvg = await fetchText(url, mapId);
  const svg = splitStrokes ? splitLongStrokes(cleanSvg(rawSvg)) : rawSvg;
  const asset: LoadedArtAsset = alignment
    ? { kind: 'svg', svg, alignment }
    : { kind: 'svg', svg };
  if (splitStrokes) markPreSplitAsset(asset);
  return asset;
}

async function loadFlagAsset(
  mapId: string,
  ref: ArtLayerRef,
  version: string | null,
): Promise<LoadedFlagAsset> {
  return (await loadArtAsset(mapId, ref, version)) as LoadedFlagAsset;
}

/**
 * Load and cache a 4-layer Map Pack from `/api/maps/<mapId>`, in the player's pick
 * among its looks (`look`), or its default look (see `resolveSkin`).
 */
export async function fetchMapPack(
  mapId: string = DEFAULT_MAP_ID,
  look: string | null = null,
): Promise<LoadedMapPack> {
  const key = packKey(mapId, look);
  const cached = packCache.get(key);
  if (cached) return cached;
  const pending = inFlight.get(key);
  if (pending) return pending;

  const task = (async () => {
    const rawManifest = await fetchJson<MapManifest>(
      `${API_BASE}/maps/${encodeURIComponent(mapId)}`,
      mapId,
    );
    const manifest = ensureAutoSkinsOnManifest(rawManifest);

    const version = packVersion(manifest);
    const skin = resolveSkin(manifest, look);
    const art = applySkinArt(manifest.layers.art, skin);
    const manifestFlags = manifest.layers.flags;
    const hasManifestFlags =
      manifestFlags != null && Object.keys(manifestFlags).length > 0;

    const [
      nodes,
      geometry,
      baseStyle,
      openings,
      defsArt,
      bgArt,
      overlayArt,
      fgArt,
      lightArt,
      bordersArt,
      snowSpringArt,
      snowFallArt,
      snowWinterArt,
      preloadedFlagEntries,
    ] = await Promise.all([
      fetchJson<NodeLayer>(resolveResourceUrl(manifest.layers.nodes), mapId),
      fetchJson<GeometryLayer>(
        resolveResourceUrl(manifest.layers.geometry),
        mapId,
      ),
      fetchJson<StyleLayer>(resolveResourceUrl(manifest.layers.style), mapId),
      manifest.layers.openings
        ? fetchJson<OpeningsLayer>(
            resolveResourceUrl(manifest.layers.openings),
            mapId,
          )
        : Promise.resolve<OpeningsLayer>({ openings: [] }),
      loadArtAsset(mapId, art.defs, version),
      loadArtAsset(mapId, art.background, version, true),
      loadArtAsset(mapId, art.overlay, version, true),
      loadArtAsset(mapId, art.foreground, version, true),
      loadArtAsset(mapId, art.light, version),
      loadArtAsset(mapId, art.borders, version),
      loadArtAsset(mapId, art.snowSpring, version),
      loadArtAsset(mapId, art.snowFall, version),
      loadArtAsset(mapId, art.snowWinter, version),
      hasManifestFlags
        ? Promise.all(
            Object.entries(manifestFlags).map(async ([pwr, ref]) => {
              return [
                pwr as Power,
                await loadFlagAsset(mapId, ref, version),
              ] as const;
            }),
          )
        : Promise.resolve(null),
    ]);
    const style = applySkinStyle(baseStyle, skin);
    const proceduralArt =
      skin && needsProceduralSkinArt(skin, manifest.layers.art)
        ? await synthesizeProceduralSkinArt(
            skin.id as Exclude<AutoSkinId, 'classic'>,
            manifest,
            nodes,
            geometry,
            `${mapId}:${version ?? ''}:${skin.id}`,
          )
        : null;

    const flagEntries =
      preloadedFlagEntries ??
      (await Promise.all(
        nodes.powers.map(async (pwr) => {
          const pStyle = style.powers[pwr.id];
          if (!pStyle?.flag || pStyle.flagDesign) return null;
          return [
            pwr.id,
            await loadFlagAsset(mapId, pStyle.flag, version),
          ] as const;
        }),
      ));
    const flags = Object.fromEntries(
      flagEntries.filter(
        (entry): entry is readonly [Power, LoadedFlagAsset] => entry !== null,
      ),
    ) as Record<Power, LoadedFlagAsset>;
    for (const [pwr, { flagDesign }] of Object.entries(style.powers)) {
      if (flagDesign) flags[pwr] = designedFlagAsset(flagDesign);
    }

    const pack: LoadedMapPack = {
      ...buildLoadedMapPack({
        manifest,
        nodes,
        geometry,
        style,
        art: {
          defs: defsArt,
          background: proceduralArt?.background ?? bgArt,
          overlay: overlayArt,
          foreground: proceduralArt?.foreground ?? fgArt,
          light: proceduralArt?.light ?? lightArt,
          borders: proceduralArt?.borders ?? bordersArt,
          snowSpring: snowSpringArt,
          snowFall: snowFallArt,
          snowWinter: snowWinterArt,
        },
        flags,
        openings,
      }),
      activeSkin: skin?.id ?? null,
      packStyle: baseStyle,
    };
    packCache.set(key, pack);
    return pack;
  })();

  inFlight.set(key, task);
  try {
    return await task;
  } finally {
    inFlight.delete(key);
  }
}

export function getCachedMapPack(
  mapId: string,
  look: string | null = null,
): LoadedMapPack | undefined {
  return packCache.get(packKey(mapId, look));
}

/** Caches a pack built elsewhere (tests, the Studio preview) as the one drawn for `look`. */
export function setCachedMapPack(
  pack: LoadedMapPack,
  look: string | null = null,
): void {
  packCache.set(packKey(pack.manifest.id, look), pack);
}

/** Fetch summaries for all publicly available Map Packs from `/api/maps`. */
export async function fetchMapManifests(): Promise<MapManifest[]> {
  return await fetchJson<MapManifest[]>(`${API_BASE}/maps`);
}

export function invalidateMapPackCache(mapId?: string): void {
  clearProceduralSkinCache(mapId);
  if (!mapId) {
    packCache.clear();
    inFlight.clear();
    return;
  }
  deleteMapEntries(packCache, mapId);
  deleteMapEntries(inFlight, mapId);
}

export function clearMapPackCache(): void {
  clearProceduralSkinCache();
  packCache.clear();
  inFlight.clear();
}
