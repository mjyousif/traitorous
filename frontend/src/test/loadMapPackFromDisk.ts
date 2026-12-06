import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLoadedMapPack } from '../map/buildMapLayout';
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

/** Synchronously load a map pack from `maps/<mapId>/` on disk for Vitest suites. */
export function loadMapPackFromDisk(
  mapId: string = 'europe_1901',
): LoadedMapPack {
  const mapDir = join(REPO_ROOT, 'maps', mapId);
  const manifest = readJson<MapManifest>(join(mapDir, 'manifest.json'));
  const nodes = readJson<NodeLayer>(join(mapDir, manifest.layers.nodes));
  const geometry = readJson<GeometryLayer>(
    join(mapDir, manifest.layers.geometry),
  );
  const style = readJson<StyleLayer>(join(mapDir, manifest.layers.style));
  const openings = manifest.layers.openings
    ? readJson<OpeningsLayer>(join(mapDir, manifest.layers.openings))
    : { openings: [] };

  const art = {
    defs: loadDiskArt(mapDir, manifest.layers.art.defs),
    background: loadDiskArt(mapDir, manifest.layers.art.background),
    overlay: loadDiskArt(mapDir, manifest.layers.art.overlay),
    foreground: loadDiskArt(mapDir, manifest.layers.art.foreground),
  };

  const flags = Object.fromEntries(
    nodes.powers
      .filter((p) => style.powers[p.id]?.flag)
      .map((p) => [
        p.id,
        loadDiskFlag(mapDir, style.powers[p.id].flag as ArtLayerRef),
      ]),
  ) as Record<Power, LoadedFlagAsset>;

  return buildLoadedMapPack({
    manifest,
    nodes,
    geometry,
    style,
    art,
    flags,
    openings,
  });
}
