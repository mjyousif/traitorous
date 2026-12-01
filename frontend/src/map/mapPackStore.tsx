import type React from 'react';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ErrorScreen, LoadingScreen } from '../components/AppStatusScreens';
import type { Power, PowerMeta } from '../types/diplomacy';
import type { LoadedMapPack } from '../types/mapPack';
import { DEFAULT_MAP_ID, fetchMapPack } from './mapPackLoader';

let activeMapPack: LoadedMapPack | null = null;
const listeners = new Set<() => void>();

export function getLoadedMapPack(): LoadedMapPack {
  if (!activeMapPack) {
    throw new Error(
      'Map pack is not loaded yet. Wrap the app in <MapPackProvider> or hydrate it in test setup.',
    );
  }
  return activeMapPack;
}

export function setLoadedMapPack(pack: LoadedMapPack): void {
  activeMapPack = pack;
  for (const listener of listeners) {
    listener();
  }
}

export function clearLoadedMapPack(): void {
  activeMapPack = null;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeMapPack(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** React hook reading the active Map Pack (SSR & renderToString safe). */
export function useMapPack(): LoadedMapPack {
  const pack = useSyncExternalStore(
    subscribeMapPack,
    () => activeMapPack,
    () => activeMapPack,
  );
  if (!pack) {
    throw new Error(
      'Map pack is not loaded yet. Wrap the app in <MapPackProvider> or hydrate it in test setup.',
    );
  }
  return pack;
}

export function getAllPowers(): Power[] {
  return getLoadedMapPack().allPowers;
}

export function getPowerMeta(power: Power): PowerMeta {
  return getLoadedMapPack().powerMeta[power];
}

export interface MapPackProviderProps {
  mapId?: string;
  children: React.ReactNode;
}

/** Loads the active Map Pack from `/api/maps/<mapId>` before rendering the app. */
export const MapPackProvider: React.FC<MapPackProviderProps> = ({
  mapId = DEFAULT_MAP_ID,
  children,
}) => {
  const pack = useSyncExternalStore(
    subscribeMapPack,
    () => activeMapPack,
    () => activeMapPack,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setErrorMsg(null);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (activeMapPack?.manifest.id === mapId) return;
    let cancelled = false;
    fetchMapPack(mapId)
      .then((loaded) => {
        if (!cancelled) {
          setErrorMsg(null);
          setLoadedMapPack(loaded);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Could not load map pack.',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mapId, attempt]);

  if (pack && pack.manifest.id === mapId) {
    return <>{children}</>;
  }
  if (errorMsg) {
    return <ErrorScreen message={errorMsg} onRetry={retry} />;
  }
  return <LoadingScreen />;
};
