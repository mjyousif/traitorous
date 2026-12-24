import { useEffect, useState } from 'react';
import type {
  GeoJsonFeatureCollection,
  NaturalEarthResolution,
} from '../../../utils/studio/worldCrop/types';

export type NaturalEarthLayerKey =
  | 'land'
  | 'lakes'
  | 'rivers_lake_centerlines'
  | 'admin_0_boundary_lines_land'
  | 'admin_1_states_provinces_lines'
  | 'glaciated_areas';

const datasetCache = new Map<string, GeoJsonFeatureCollection>();
const inflightCache = new Map<string, Promise<GeoJsonFeatureCollection>>();

async function loadDataset(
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

export interface NaturalEarthDataState {
  land: GeoJsonFeatureCollection | null;
  lakes: GeoJsonFeatureCollection | null;
  rivers: GeoJsonFeatureCollection | null;
  borders: GeoJsonFeatureCollection | null;
  admin1: GeoJsonFeatureCollection | null;
  glaciated: GeoJsonFeatureCollection | null;
  loading: boolean;
  error: string | null;
}

export interface UseNaturalEarthDataOptions {
  enabled?: boolean;
  resolution: NaturalEarthResolution;
  loadRivers: boolean;
  loadBorders: boolean;
  loadAdmin1?: boolean;
  loadGlaciated: boolean;
}

/** On-demand loader with module-level caching for Natural Earth GeoJSON files in `/studio-geo/`. */
export function useNaturalEarthData({
  enabled = true,
  resolution,
  loadRivers,
  loadBorders,
  loadAdmin1 = false,
  loadGlaciated,
}: UseNaturalEarthDataOptions): NaturalEarthDataState {
  const [land, setLand] = useState<GeoJsonFeatureCollection | null>(
    () => datasetCache.get(`ne_${resolution}_land`) ?? null,
  );
  const [lakes, setLakes] = useState<GeoJsonFeatureCollection | null>(
    () => datasetCache.get(`ne_${resolution}_lakes`) ?? null,
  );
  const [rivers, setRivers] = useState<GeoJsonFeatureCollection | null>(() =>
    loadRivers
      ? (datasetCache.get(`ne_${resolution}_rivers_lake_centerlines`) ?? null)
      : null,
  );
  const [borders, setBorders] = useState<GeoJsonFeatureCollection | null>(() =>
    loadBorders
      ? (datasetCache.get(`ne_${resolution}_admin_0_boundary_lines_land`) ??
        null)
      : null,
  );
  const [admin1, setAdmin1] = useState<GeoJsonFeatureCollection | null>(() =>
    loadAdmin1
      ? (datasetCache.get(`ne_${resolution}_admin_1_states_provinces_lines`) ??
        null)
      : null,
  );
  const [glaciated, setGlaciated] = useState<GeoJsonFeatureCollection | null>(
    () =>
      loadGlaciated
        ? (datasetCache.get(`ne_${resolution}_glaciated_areas`) ?? null)
        : null,
  );
  const [loadingCount, setLoadingCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Immediately sync all layer states to the target resolution cache so switching
  // 110m <-> 50m never briefly mixes land from one scale with layers from another.
  useEffect(() => {
    setLand(datasetCache.get(`ne_${resolution}_land`) ?? null);
    setLakes(datasetCache.get(`ne_${resolution}_lakes`) ?? null);
    setRivers(
      loadRivers
        ? (datasetCache.get(`ne_${resolution}_rivers_lake_centerlines`) ?? null)
        : null,
    );
    setBorders(
      loadBorders
        ? (datasetCache.get(`ne_${resolution}_admin_0_boundary_lines_land`) ??
            null)
        : null,
    );
    setAdmin1(
      loadAdmin1
        ? (datasetCache.get(
            `ne_${resolution}_admin_1_states_provinces_lines`,
          ) ?? null)
        : null,
    );
    setGlaciated(
      loadGlaciated
        ? (datasetCache.get(`ne_${resolution}_glaciated_areas`) ?? null)
        : null,
    );
  }, [resolution, loadRivers, loadBorders, loadAdmin1, loadGlaciated]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const finish = () => {
      if (!active) return;
      active = false;
      setLoadingCount((c) => Math.max(0, c - 1));
    };
    setError(null);
    setLoadingCount((c) => c + 1);
    loadDataset(resolution, 'land')
      .then((data) => {
        if (active) setLand(data);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Failed to load land layer.',
          );
        }
      })
      .finally(finish);
    return finish;
  }, [enabled, resolution]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const finish = () => {
      if (!active) return;
      active = false;
      setLoadingCount((c) => Math.max(0, c - 1));
    };
    setLoadingCount((c) => c + 1);
    loadDataset(resolution, 'lakes')
      .then((data) => {
        if (active) setLakes(data);
      })
      .catch(() => {
        // Optional layer: silently omit lakes if missing.
      })
      .finally(finish);
    return finish;
  }, [enabled, resolution]);

  useEffect(() => {
    if (!enabled || !loadRivers) return;
    let active = true;
    const finish = () => {
      if (!active) return;
      active = false;
      setLoadingCount((c) => Math.max(0, c - 1));
    };
    setLoadingCount((c) => c + 1);
    loadDataset(resolution, 'rivers_lake_centerlines')
      .then((data) => {
        if (active) setRivers(data);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Failed to load rivers layer.',
          );
        }
      })
      .finally(finish);
    return finish;
  }, [enabled, resolution, loadRivers]);

  useEffect(() => {
    if (!enabled || !loadBorders) return;
    let active = true;
    const finish = () => {
      if (!active) return;
      active = false;
      setLoadingCount((c) => Math.max(0, c - 1));
    };
    setLoadingCount((c) => c + 1);
    loadDataset(resolution, 'admin_0_boundary_lines_land')
      .then((data) => {
        if (active) setBorders(data);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load borders layer.',
          );
        }
      })
      .finally(finish);
    return finish;
  }, [enabled, resolution, loadBorders]);

  useEffect(() => {
    if (!enabled || !loadAdmin1) return;
    let active = true;
    const finish = () => {
      if (!active) return;
      active = false;
      setLoadingCount((c) => Math.max(0, c - 1));
    };
    setLoadingCount((c) => c + 1);
    loadDataset(resolution, 'admin_1_states_provinces_lines')
      .then((data) => {
        if (active) setAdmin1(data);
      })
      .catch(() => {
        // Optional reference layer: silently omit if unavailable.
      })
      .finally(finish);
    return finish;
  }, [enabled, resolution, loadAdmin1]);

  useEffect(() => {
    if (!enabled || !loadGlaciated) return;
    let active = true;
    const finish = () => {
      if (!active) return;
      active = false;
      setLoadingCount((c) => Math.max(0, c - 1));
    };
    setLoadingCount((c) => c + 1);
    loadDataset(resolution, 'glaciated_areas')
      .then((data) => {
        if (active) setGlaciated(data);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load glaciated areas layer.',
          );
        }
      })
      .finally(finish);
    return finish;
  }, [enabled, resolution, loadGlaciated]);

  if (!enabled) {
    return {
      land: null,
      lakes: null,
      rivers: null,
      borders: null,
      admin1: null,
      glaciated: null,
      loading: false,
      error: null,
    };
  }

  return {
    land,
    lakes,
    rivers: loadRivers ? rivers : null,
    borders: loadBorders ? borders : null,
    admin1: loadAdmin1 ? admin1 : null,
    glaciated: loadGlaciated ? glaciated : null,
    loading: loadingCount > 0,
    error,
  };
}
