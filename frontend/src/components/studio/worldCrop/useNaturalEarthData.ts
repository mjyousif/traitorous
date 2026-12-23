import { useEffect, useState } from 'react';
import type {
  GeoJsonFeatureCollection,
  NaturalEarthResolution,
} from '../../../utils/studio/worldCrop/types';

export type NaturalEarthLayerKey =
  | 'land'
  | 'rivers_lake_centerlines'
  | 'admin_0_boundary_lines_land'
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

export interface NaturalEarthDataState {
  land: GeoJsonFeatureCollection | null;
  rivers: GeoJsonFeatureCollection | null;
  borders: GeoJsonFeatureCollection | null;
  glaciated: GeoJsonFeatureCollection | null;
  loading: boolean;
  error: string | null;
}

export interface UseNaturalEarthDataOptions {
  resolution: NaturalEarthResolution;
  loadRivers: boolean;
  loadBorders: boolean;
  loadGlaciated: boolean;
}

/** On-demand loader with module-level caching for Natural Earth GeoJSON files in `/studio-geo/`. */
export function useNaturalEarthData({
  resolution,
  loadRivers,
  loadBorders,
  loadGlaciated,
}: UseNaturalEarthDataOptions): NaturalEarthDataState {
  const [land, setLand] = useState<GeoJsonFeatureCollection | null>(
    () => datasetCache.get(`ne_${resolution}_land`) ?? null,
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
  const [glaciated, setGlaciated] = useState<GeoJsonFeatureCollection | null>(
    () =>
      loadGlaciated
        ? (datasetCache.get(`ne_${resolution}_glaciated_areas`) ?? null)
        : null,
  );
  const [loadingCount, setLoadingCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setLoadingCount((c) => c + 1);
    loadDataset(resolution, 'land')
      .then((data) => {
        if (!cancelled) setLand(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Failed to load land layer.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCount((c) => Math.max(0, c - 1));
      });
    return () => {
      cancelled = true;
    };
  }, [resolution]);

  useEffect(() => {
    if (!loadRivers) return;
    let cancelled = false;
    setLoadingCount((c) => c + 1);
    loadDataset(resolution, 'rivers_lake_centerlines')
      .then((data) => {
        if (!cancelled) setRivers(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Failed to load rivers layer.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCount((c) => Math.max(0, c - 1));
      });
    return () => {
      cancelled = true;
    };
  }, [resolution, loadRivers]);

  useEffect(() => {
    if (!loadBorders) return;
    let cancelled = false;
    setLoadingCount((c) => c + 1);
    loadDataset(resolution, 'admin_0_boundary_lines_land')
      .then((data) => {
        if (!cancelled) setBorders(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load borders layer.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCount((c) => Math.max(0, c - 1));
      });
    return () => {
      cancelled = true;
    };
  }, [resolution, loadBorders]);

  useEffect(() => {
    if (!loadGlaciated) return;
    let cancelled = false;
    setLoadingCount((c) => c + 1);
    loadDataset(resolution, 'glaciated_areas')
      .then((data) => {
        if (!cancelled) setGlaciated(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load glaciated areas layer.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCount((c) => Math.max(0, c - 1));
      });
    return () => {
      cancelled = true;
    };
  }, [resolution, loadGlaciated]);

  return {
    land,
    rivers: loadRivers ? rivers : null,
    borders: loadBorders ? borders : null,
    glaciated: loadGlaciated ? glaciated : null,
    loading: loadingCount > 0,
    error,
  };
}
