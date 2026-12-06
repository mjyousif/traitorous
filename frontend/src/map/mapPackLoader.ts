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
import { buildLoadedMapPack } from './buildMapLayout';

export const DEFAULT_MAP_ID = 'europe_1901';

const packCache = new Map<string, LoadedMapPack>();
const inFlight = new Map<string, Promise<LoadedMapPack>>();

/** Resolve a backend-relative or absolute resource URL against `API_BASE`. */
function resolveResourceUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const apiOrigin = API_BASE.replace(/\/api\/?$/, '');
  if (pathOrUrl.startsWith('/api/')) {
    return `${apiOrigin}${pathOrUrl}`;
  }
  return pathOrUrl;
}

/** Resolve an art/flag asset ref relative to the map's `/api/maps/<id>/art/...` route. */
function resolveArtUrl(mapId: string, asset: string): string {
  if (/^https?:\/\//i.test(asset) || asset.startsWith('/api/')) {
    return resolveResourceUrl(asset);
  }
  const rel = asset.replace(/^\/+/, '').replace(/^art\//, '');
  return resolveResourceUrl(`/api/maps/${mapId}/art/${rel}`);
}

async function fetchWithOptionalAuth(url: string): Promise<Response> {
  const { authedFetch } = await import('../lib/supabase');
  return authedFetch(url);
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetchWithOptionalAuth(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch map resource (${res.status}): ${url}`);
  }
  return (await res.json()) as T;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetchWithOptionalAuth(url);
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
): Promise<LoadedArtAsset | undefined> {
  if (!ref) return undefined;
  const url = resolveArtUrl(mapId, ref.asset);
  const alignment = extractAlignment(ref);
  if (ref.kind === 'image') {
    return alignment
      ? { kind: 'image', url, alignment }
      : { kind: 'image', url };
  }
  const svg = await fetchText(url);
  return alignment ? { kind: 'svg', svg, alignment } : { kind: 'svg', svg };
}

async function loadFlagAsset(
  mapId: string,
  ref: ArtLayerRef,
): Promise<LoadedFlagAsset> {
  return (await loadArtAsset(mapId, ref)) as LoadedFlagAsset;
}

/** Load and cache a 4-layer Map Pack from `/api/maps/<mapId>`. */
export async function fetchMapPack(
  mapId: string = DEFAULT_MAP_ID,
): Promise<LoadedMapPack> {
  const cached = packCache.get(mapId);
  if (cached) return cached;
  const pending = inFlight.get(mapId);
  if (pending) return pending;

  const task = (async () => {
    const manifest = await fetchJson<MapManifest>(
      `${API_BASE}/maps/${encodeURIComponent(mapId)}`,
    );

    const [
      nodes,
      geometry,
      style,
      openings,
      defsArt,
      bgArt,
      overlayArt,
      fgArt,
    ] = await Promise.all([
      fetchJson<NodeLayer>(resolveResourceUrl(manifest.layers.nodes)),
      fetchJson<GeometryLayer>(resolveResourceUrl(manifest.layers.geometry)),
      fetchJson<StyleLayer>(resolveResourceUrl(manifest.layers.style)),
      manifest.layers.openings
        ? fetchJson<OpeningsLayer>(resolveResourceUrl(manifest.layers.openings))
        : Promise.resolve<OpeningsLayer>({ openings: [] }),
      loadArtAsset(mapId, manifest.layers.art.defs),
      loadArtAsset(mapId, manifest.layers.art.background),
      loadArtAsset(mapId, manifest.layers.art.overlay),
      loadArtAsset(mapId, manifest.layers.art.foreground),
    ]);

    const flagEntries = await Promise.all(
      nodes.powers.map(async (pwr) => {
        const pStyle = style.powers[pwr.id];
        if (!pStyle?.flag) return null;
        return [pwr.id, await loadFlagAsset(mapId, pStyle.flag)] as const;
      }),
    );
    const flags = Object.fromEntries(
      flagEntries.filter(
        (entry): entry is readonly [Power, LoadedFlagAsset] => entry !== null,
      ),
    ) as Record<Power, LoadedFlagAsset>;

    const pack = buildLoadedMapPack({
      manifest,
      nodes,
      geometry,
      style,
      art: {
        defs: defsArt,
        background: bgArt,
        overlay: overlayArt,
        foreground: fgArt,
      },
      flags,
      openings,
    });
    packCache.set(mapId, pack);
    return pack;
  })();

  inFlight.set(mapId, task);
  try {
    return await task;
  } finally {
    inFlight.delete(mapId);
  }
}

export function getCachedMapPack(mapId: string): LoadedMapPack | undefined {
  return packCache.get(mapId);
}

export function setCachedMapPack(pack: LoadedMapPack): void {
  packCache.set(pack.manifest.id, pack);
}

/** Fetch summaries for all publicly available Map Packs from `/api/maps`. */
export async function fetchMapManifests(): Promise<MapManifest[]> {
  return await fetchJson<MapManifest[]>(`${API_BASE}/maps`);
}

export function invalidateMapPackCache(mapId?: string): void {
  if (!mapId) {
    packCache.clear();
    inFlight.clear();
    return;
  }
  packCache.delete(mapId);
  inFlight.delete(mapId);
}

export function clearMapPackCache(): void {
  packCache.clear();
  inFlight.clear();
}
