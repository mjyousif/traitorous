import type React from 'react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Power, PowerMeta } from '../types/diplomacy';
import type { LoadedMapPack } from '../types/mapPack';
import {
  DEFAULT_DISPLAY_PREFS,
  readStoredDisplayPrefs,
  type Theme,
} from '../utils/displayPrefs';
import { shownTheme } from '../utils/themeFlags';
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

// The player's interface theme and their pick among its looks (`DisplayPrefs.mapLook`), which
// decide the look every map is drawn in. Read from the device at start so the first load is
// already in the right look; `setMapTheme` keeps them current. The server's flags are not known
// yet, so a saved Frutiger Aero starts as the default theme.
const startPrefs = readStoredDisplayPrefs() ?? DEFAULT_DISPLAY_PREFS;
let mapTheme: Theme = shownTheme(startPrefs.theme, false);
let mapLook: string | null = startPrefs.mapLook;

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getActiveMapId(): string {
  return activeMapId;
}

const DEFAULT_POWERS: Power[] = [
  'FRANCE',
  'ENGLAND',
  'GERMANY',
  'ITALY',
  'AUSTRIA',
  'RUSSIA',
  'TURKEY',
];

const DEFAULT_POWER_META: Record<string, PowerMeta> = {
  FRANCE: {
    id: 'FRANCE',
    name: 'French Republic',
    shortName: 'France',
    adjective: 'French',
    color: '#34789e',
    fillColor: '#6aa9c9',
    borderColor: '#215473',
    lightBg: 'rgba(52, 120, 158, 0.16)',
  },
  ENGLAND: {
    id: 'ENGLAND',
    name: 'United Kingdom',
    shortName: 'England',
    adjective: 'British',
    color: '#1b3f8a',
    fillColor: '#24488f',
    borderColor: '#0f2556',
    lightBg: 'rgba(27, 63, 138, 0.18)',
  },
  GERMANY: {
    id: 'GERMANY',
    name: 'German Empire',
    shortName: 'Germany',
    adjective: 'German',
    color: '#36312b',
    fillColor: '#7d756b',
    borderColor: '#1f1c18',
    lightBg: 'rgba(54, 49, 43, 0.18)',
  },
  ITALY: {
    id: 'ITALY',
    name: 'Kingdom of Italy',
    shortName: 'Italy',
    adjective: 'Italian',
    color: '#2f6e49',
    fillColor: '#5da177',
    borderColor: '#1e4d31',
    lightBg: 'rgba(47, 110, 73, 0.16)',
  },
  AUSTRIA: {
    id: 'AUSTRIA',
    name: 'Austria-Hungary',
    shortName: 'Austria',
    adjective: 'Austro-Hungarian',
    color: '#9c3333',
    fillColor: '#c96565',
    borderColor: '#6e1f1f',
    lightBg: 'rgba(156, 51, 51, 0.16)',
  },
  RUSSIA: {
    id: 'RUSSIA',
    name: 'Russian Empire',
    shortName: 'Russia',
    adjective: 'Russian',
    color: '#74356f',
    fillColor: '#83507e',
    borderColor: '#4c1f48',
    lightBg: 'rgba(116, 53, 111, 0.16)',
  },
  TURKEY: {
    id: 'TURKEY',
    name: 'Ottoman Empire',
    shortName: 'Turkey',
    adjective: 'Ottoman',
    color: '#c9a635',
    fillColor: '#e8d074',
    borderColor: '#8c721c',
    lightBg: 'rgba(201, 166, 53, 0.16)',
  },
};

export function findLoadedMapPack(mapId?: string): LoadedMapPack | null {
  const targetId = mapId ?? activeMapId;
  return packsById.get(targetId) ?? packsById.get(activeMapId) ?? null;
}

export function getLoadedMapPack(mapId?: string): LoadedMapPack {
  const pack = findLoadedMapPack(mapId);
  if (!pack) {
    throw new Error(
      'Map pack is not loaded yet. Wrap the app in <MapPackProvider> or hydrate it in test setup.',
    );
  }
  return pack;
}

export function setLoadedMapPack(pack: LoadedMapPack): void {
  packsById.set(pack.manifest.id, pack);
  setCachedMapPack(pack, mapTheme, mapLook);
  activeMapId = pack.manifest.id;
  emitChange();
}

export function getMapTheme(): Theme {
  return mapTheme;
}

/**
 * Draws every map in the look the theme `next` and the player's pick `nextLook` ask for. A loaded
 * map whose look changes is fetched in the new look and swapped in once ready, so the board never
 * goes blank; if that fetch fails the map stays in the look it had.
 */
export function setMapTheme(next: Theme, nextLook: string | null = null): void {
  const previous = mapTheme;
  const previousLook = mapLook;
  mapTheme = next;
  mapLook = nextLook;
  for (const [mapId, pack] of packsById) {
    if (pack.manifest.id !== mapId) continue;
    const before =
      resolveSkin(pack.manifest, previous, previousLook)?.id ?? null;
    const after = resolveSkin(pack.manifest, next, nextLook)?.id ?? null;
    if (before === after) continue;
    pendingMapRequests.delete(mapId);
    fetchMapPack(mapId, next, nextLook)
      .then((loaded) => {
        // Only the latest choice lands, if the player clicked through several
        if (
          (loaded.activeSkin ?? null) !==
          (resolveSkin(loaded.manifest, mapTheme, mapLook)?.id ?? null)
        )
          return;
        packsById.set(mapId, loaded);
        emitChange();
      })
      .catch((err: unknown) => {
        console.warn(
          `Could not load the ${nextLook ?? next} look for ${mapId}`,
          err,
        );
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
    packsById.get(mapId) ?? getCachedMapPack(mapId, mapTheme, mapLook);
  if (existing) {
    if (!packsById.has(mapId)) {
      packsById.set(mapId, existing);
      emitChange();
    }
    return existing;
  }

  const inflight = pendingMapRequests.get(mapId);
  if (inflight) return inflight;

  const task = fetchMapPack(mapId, mapTheme, mapLook)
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

export function useOptionalMapPack(): LoadedMapPack | null {
  return useSyncExternalStore(
    subscribeMapPack,
    () => packsById.get(activeMapId) ?? null,
    () => packsById.get(activeMapId) ?? null,
  );
}

export function useMapPack(): LoadedMapPack {
  const pack = useOptionalMapPack();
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
      getCachedMapPack(targetId, mapTheme, mapLook) ??
      null,
    () =>
      packsById.get(targetId) ??
      getCachedMapPack(targetId, mapTheme, mapLook) ??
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
  return findLoadedMapPack(mapId)?.allPowers ?? DEFAULT_POWERS;
}

export function getPowerMeta(power: Power, mapId?: string): PowerMeta {
  const meta = findLoadedMapPack(mapId)?.powerMeta[power];
  if (meta) return meta;
  const fallback = DEFAULT_POWER_META[power];
  if (fallback) return fallback;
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
    setError(null);
    if (packsById.has(mapId)) {
      if (activeMapId !== mapId) {
        activeMapId = mapId;
        emitChange();
      }
      return;
    }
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
          flex: 1,
          minHeight: 0,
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
