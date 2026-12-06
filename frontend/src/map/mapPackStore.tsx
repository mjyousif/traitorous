import type React from 'react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Power, PowerMeta } from '../types/diplomacy';
import type { LoadedMapPack } from '../types/mapPack';
import { readStoredDisplayPrefs } from '../utils/displayPrefs';
import type { MapLookChoices } from '../utils/mapLookPrefs';
import {
  DEFAULT_MAP_ID,
  fetchMapPack,
  getCachedMapPack,
  invalidateMapPackCache,
  setCachedMapPack,
} from './mapPackLoader';
import { resolveSkin } from './mapSkins';

const packsById = new Map<string, LoadedMapPack>();
let activeMapId: string = DEFAULT_MAP_ID;
const listeners = new Set<() => void>();
const pendingMapRequests = new Map<string, Promise<LoadedMapPack>>();

// The look this player picked for each map (a display setting). Read from the device at
// start so the first load is already in the right look; `setMapLookChoices` keeps it current.
let lookChoices: MapLookChoices = readStoredDisplayPrefs()?.mapLooks ?? {};

const requestedSkin = (mapId: string): string | null =>
  lookChoices[mapId] ?? null;

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getActiveMapId(): string {
  return activeMapId;
}

export function getLoadedMapPack(mapId?: string): LoadedMapPack {
  const targetId = mapId ?? activeMapId;
  const pack = packsById.get(targetId) ?? packsById.get(activeMapId);
  if (!pack) {
    throw new Error(
      'Map pack is not loaded yet. Wrap the app in <MapPackProvider> or hydrate it in test setup.',
    );
  }
  return pack;
}

export function setLoadedMapPack(pack: LoadedMapPack): void {
  packsById.set(pack.manifest.id, pack);
  setCachedMapPack(pack, requestedSkin(pack.manifest.id));
  activeMapId = pack.manifest.id;
  emitChange();
}

export function clearLoadedMapPack(): void {
  packsById.clear();
  pendingMapRequests.clear();
  activeMapId = DEFAULT_MAP_ID;
  emitChange();
}

export function getMapLookChoices(): MapLookChoices {
  return lookChoices;
}

/**
 * Applies the player's look choices. A loaded map whose look changes is fetched in the new
 * look and swapped in once ready, so the board never goes blank; if that fetch fails the
 * map stays in the look it had.
 */
export function setMapLookChoices(next: MapLookChoices): void {
  const previous = lookChoices;
  lookChoices = next;
  for (const [mapId, pack] of packsById) {
    if (pack.manifest.id !== mapId) continue;
    const before = resolveSkin(pack.manifest, previous[mapId])?.id ?? null;
    const after = resolveSkin(pack.manifest, next[mapId])?.id ?? null;
    if (before === after) continue;
    pendingMapRequests.delete(mapId);
    fetchMapPack(mapId, requestedSkin(mapId))
      .then((loaded) => {
        // Only the latest choice lands, if the player clicked through several looks
        if (
          (loaded.activeSkin ?? null) !==
          (resolveSkin(loaded.manifest, lookChoices[mapId])?.id ?? null)
        )
          return;
        packsById.set(mapId, loaded);
        emitChange();
      })
      .catch((err: unknown) => {
        console.warn(`Could not load the chosen look for ${mapId}`, err);
      });
  }
}

export function invalidateMapPack(mapId?: string): void {
  invalidateMapPackCache(mapId);
  if (!mapId) {
    packsById.clear();
    pendingMapRequests.clear();
  } else {
    packsById.delete(mapId);
    pendingMapRequests.delete(mapId);
  }
  emitChange();
}

export function subscribeMapPack(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Ensures a map pack is loaded in `packsById` without changing the active workspace map. */
export async function ensureMapPackLoaded(
  mapId: string = DEFAULT_MAP_ID,
): Promise<LoadedMapPack> {
  const existing =
    packsById.get(mapId) ?? getCachedMapPack(mapId, requestedSkin(mapId));
  if (existing) {
    if (!packsById.has(mapId)) {
      packsById.set(mapId, existing);
      emitChange();
    }
    return existing;
  }

  const inflight = pendingMapRequests.get(mapId);
  if (inflight) return inflight;

  const task = fetchMapPack(mapId, requestedSkin(mapId))
    .then((loaded) => {
      packsById.set(loaded.manifest.id, loaded);
      if (loaded.manifest.id !== mapId) {
        packsById.set(mapId, loaded);
      }
      emitChange();
      return loaded;
    })
    .finally(() => {
      pendingMapRequests.delete(mapId);
    });
  pendingMapRequests.set(mapId, task);
  return task;
}

/** Switches the active workspace Map Pack smoothly without unmounting `<App />`. */
export async function activateMapPack(
  mapId: string = DEFAULT_MAP_ID,
): Promise<LoadedMapPack> {
  const targetId = mapId || DEFAULT_MAP_ID;
  if (activeMapId === targetId && packsById.has(targetId)) {
    return packsById.get(targetId) as LoadedMapPack;
  }
  const loaded = await ensureMapPackLoaded(targetId);
  activeMapId = loaded.manifest.id;
  emitChange();
  return loaded;
}

export function useMapPack(): LoadedMapPack {
  const pack = useSyncExternalStore(
    subscribeMapPack,
    () => packsById.get(activeMapId) ?? null,
    () => packsById.get(activeMapId) ?? null,
  );
  if (!pack) {
    throw new Error(
      'Map pack is not loaded yet. Wrap the app in <MapPackProvider> or hydrate it in test setup.',
    );
  }
  return pack;
}

/**
 * Subscribe to a specific `mapId` without mutating the active workspace map.
 * Used by multi-map surfaces (e.g. Lobby `MiniMap` cards and `GameBrowserRow`).
 */
export function useMapPackById(mapId?: string): LoadedMapPack | null {
  const targetId = mapId || activeMapId;
  const cached = useSyncExternalStore(
    subscribeMapPack,
    () =>
      packsById.get(targetId) ??
      getCachedMapPack(targetId, requestedSkin(targetId)) ??
      null,
    () =>
      packsById.get(targetId) ??
      getCachedMapPack(targetId, requestedSkin(targetId)) ??
      null,
  );

  useEffect(() => {
    if (!packsById.has(targetId)) {
      void ensureMapPackLoaded(targetId).catch(() => {
        // Callers handle `null` cleanly if a preview map fails to fetch.
      });
    }
  }, [targetId]);

  return cached;
}

export function getAllPowers(mapId?: string): Power[] {
  return getLoadedMapPack(mapId).allPowers;
}

export function getPowerMeta(power: Power, mapId?: string): PowerMeta {
  const meta = getLoadedMapPack(mapId).powerMeta[power];
  if (meta) return meta;
  return {
    id: power,
    name: power,
    shortName: power,
    adjective: power,
    color: '#64748b',
    fillColor: '#94a3b8',
    borderColor: '#334155',
    lightBg: 'rgba(100, 116, 139, 0.16)',
  };
}

export interface MapPackProviderProps {
  mapId?: string;
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

export const MapPackProvider: React.FC<MapPackProviderProps> = ({
  mapId = DEFAULT_MAP_ID,
  fallback = null,
  children,
}) => {
  const loaded = useSyncExternalStore(
    subscribeMapPack,
    () => packsById.get(activeMapId) ?? null,
    () => packsById.get(activeMapId) ?? null,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (packsById.has(mapId)) {
      if (activeMapId !== mapId) {
        activeMapId = mapId;
        emitChange();
      }
      return;
    }
    setError(null);
    activateMapPack(mapId).catch((err: unknown) => {
      if (!cancelled) {
        setError(
          err instanceof Error ? err.message : 'Failed to load map pack',
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [mapId]);

  if (error) {
    return (
      <div
        role="alert"
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          color: '#f8fafc',
          background: '#0f172a',
        }}
      >
        <p>Failed to load map resources: {error}</p>
      </div>
    );
  }

  if (!loaded) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
};
