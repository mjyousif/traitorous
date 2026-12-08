import { useEffect, useSyncExternalStore } from 'react';
import { apiFetch } from './api';

const gameNames = new Map<string, string | null>();
const inFlight = new Set<string>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function fetchGameName(gameId: string): Promise<void> {
  if (gameNames.has(gameId) || inFlight.has(gameId)) return;
  inFlight.add(gameId);
  try {
    const res = await apiFetch(`/games/${encodeURIComponent(gameId)}`);
    if (res.ok) {
      const data = (await res.json()) as { name?: unknown };
      const name = typeof data.name === 'string' ? data.name.trim() : '';
      gameNames.set(gameId, name || null);
    } else {
      gameNames.set(gameId, null);
    }
  } catch {
    gameNames.set(gameId, null);
  } finally {
    inFlight.delete(gameId);
    notify();
  }
}

/** Returns the resolved game name for `gameId`, or `null` while loading / unavailable. */
export function useGameLinkName(gameId: string): string | null {
  const name = useSyncExternalStore(
    subscribe,
    () => gameNames.get(gameId) ?? null,
    () => gameNames.get(gameId) ?? null,
  );
  useEffect(() => {
    void fetchGameName(gameId);
  }, [gameId]);
  return name;
}

/** Clears the cached game names (for unit tests). */
export function resetGameLinkCache(): void {
  gameNames.clear();
  inFlight.clear();
}
