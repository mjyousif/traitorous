import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLoadedMapPack } from '../map/buildMapLayout';
import { applySkinArt, applySkinStyle, resolveSkin } from '../map/mapSkins';
import type { Power } from '../types/diplomacy';
import type {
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

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const packCache = new Map<string, LoadedMapPack>();

function readJson<T>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, 'utf8')) as T;
}

function loadDiskArt(
  mapDir: string,
  ref: ArtLayerRef | undefined,
): LoadedArtAsset | undefined {
  if (!ref) return undefined;
  if (ref.kind === 'image') return { kind: 'image', url: ref.asset };
  return { kind: 'svg', svg: readFileSync(join(mapDir, ref.asset), 'utf8') };
}

function loadDiskFlag(mapDir: string, ref: ArtLayerRef): LoadedFlagAsset {
  if (ref.kind === 'image') return { kind: 'image', url: ref.asset };
  return { kind: 'svg', svg: readFileSync(join(mapDir, ref.asset), 'utf8') };
}

/**
 * Synchronously load a map pack from `maps/<mapId>/` on disk for Vitest suites, in the look
 * the interface `theme` and the player's pick (`look`) draw it in, as the app's loader would.
 */
export function loadMapPackFromDisk(
  mapId: string = 'europe_1901',
  theme: string | null = null,
  look: string | null = null,
): LoadedMapPack {
  const cacheKey = `${mapId}::${theme ?? ''}::${look ?? ''}`;
  const cached = packCache.get(cacheKey);
  if (cached) return cached;

  const mapDir = join(REPO_ROOT, 'maps', mapId);
  const manifest = readJson<MapManifest>(join(mapDir, 'manifest.json'));
  const nodes = readJson<NodeLayer>(join(mapDir, manifest.layers.nodes));
  const geometry = readJson<GeometryLayer>(
    join(mapDir, manifest.layers.geometry),
  );
  const skin = resolveSkin(manifest, theme, look);
  const packStyle = readJson<StyleLayer>(join(mapDir, manifest.layers.style));
  const style = applySkinStyle(packStyle, skin);
  const artRefs = applySkinArt(manifest.layers.art, skin);
  const openings = manifest.layers.openings
    ? readJson<OpeningsLayer>(join(mapDir, manifest.layers.openings))
    : { openings: [] };

  const art = {
    defs: loadDiskArt(mapDir, artRefs.defs),
    background: loadDiskArt(mapDir, artRefs.background),
    overlay: loadDiskArt(mapDir, artRefs.overlay),
    foreground: loadDiskArt(mapDir, artRefs.foreground),
    light: loadDiskArt(mapDir, artRefs.light),
    borders: loadDiskArt(mapDir, artRefs.borders),
    snowSpring: loadDiskArt(mapDir, artRefs.snowSpring),
    snowFall: loadDiskArt(mapDir, artRefs.snowFall),
    snowWinter: loadDiskArt(mapDir, artRefs.snowWinter),
  };

  const flags = Object.fromEntries(
    nodes.powers
      .filter((p) => style.powers[p.id]?.flag)
      .map((p) => [
        p.id,
        loadDiskFlag(mapDir, style.powers[p.id].flag as ArtLayerRef),
      ]),
  ) as Record<Power, LoadedFlagAsset>;

  const loaded: LoadedMapPack = {
    ...buildLoadedMapPack({
      manifest,
      nodes,
      geometry,
      style,
      art,
      flags,
      openings,
    }),
    activeSkin: skin?.id ?? null,
    packStyle,
  };
  packCache.set(cacheKey, loaded);
  return loaded;
}
