import type { GeoJsonFeatureCollection, NaturalEarthResolution } from './types';

type NaturalEarthLayerKey =
  | 'land'
  | 'lakes'
  | 'rivers_lake_centerlines'
  | 'admin_0_boundary_lines_land'
  | 'admin_1_states_provinces_lines'
  | 'glaciated_areas';

export const datasetCache = new Map<string, GeoJsonFeatureCollection>();
const inflightCache = new Map<string, Promise<GeoJsonFeatureCollection>>();

export async function loadDataset(
  resolution: NaturalEarthResolution,
  layer: NaturalEarthLayerKey,
): Promise<GeoJsonFeatureCollection> {
  const key = `ne_${resolution}_${layer}`;
  const cached = datasetCache.get(key);
  if (cached) return cached;

  const pending = inflightCache.get(key);
  if (pending) return pending;

  const url = `/studio-geo/${key}.json`;
  const promise = fetch(url)
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`Failed to load ${url} (${res.status})`);
      }
      const json = (await res.json()) as GeoJsonFeatureCollection;
      datasetCache.set(key, json);
      return json;
    })
    .finally(() => {
      inflightCache.delete(key);
    });

  inflightCache.set(key, promise);
  return promise;
}

export interface NaturalEarthBundle {
  land: GeoJsonFeatureCollection;
  lakes: GeoJsonFeatureCollection | null;
  rivers: GeoJsonFeatureCollection | null;
  borders: GeoJsonFeatureCollection | null;
  admin1: GeoJsonFeatureCollection | null;
  glaciated: GeoJsonFeatureCollection | null;
}

export async function loadNaturalEarthBundle(
  resolution: NaturalEarthResolution,
  opts: {
    loadRivers: boolean;
    loadBorders: boolean;
    loadAdmin1: boolean;
    loadGlaciated: boolean;
  },
): Promise<NaturalEarthBundle> {
  const [land, lakes, rivers, borders, admin1, glaciated] = await Promise.all([
    loadDataset(resolution, 'land'),
    loadDataset(resolution, 'lakes').catch(() => null),
    opts.loadRivers
      ? loadDataset(resolution, 'rivers_lake_centerlines').catch(() => null)
      : Promise.resolve(null),
    opts.loadBorders
      ? loadDataset(resolution, 'admin_0_boundary_lines_land').catch(() => null)
      : Promise.resolve(null),
    opts.loadAdmin1
      ? loadDataset(resolution, 'admin_1_states_provinces_lines').catch(
          () => null,
        )
      : Promise.resolve(null),
    opts.loadGlaciated
      ? loadDataset(resolution, 'glaciated_areas').catch(() => null)
      : Promise.resolve(null),
  ]);
  return { land, lakes, rivers, borders, admin1, glaciated };
}
