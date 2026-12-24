import type { LockedSilhouetteDraftData } from './studioTypes';

const KEY_PREFIX = 'traitorous_studio_silhouette_v1:';
const memoryCache = new Map<string, LockedSilhouetteDraftData>();

function storageKey(mapId: string): string {
  return `${KEY_PREFIX}${mapId}`;
}

export function readCachedLockedSilhouette(
  mapId: string,
): LockedSilhouetteDraftData | undefined {
  const mem = memoryCache.get(mapId);
  if (mem) return mem;
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) {
      return undefined;
    }
    const raw = window.sessionStorage.getItem(storageKey(mapId));
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as LockedSilhouetteDraftData;
    if (!parsed || !Array.isArray(parsed.landPolygons)) return undefined;
    memoryCache.set(mapId, parsed);
    return parsed;
  } catch {
    return undefined;
  }
}

export function writeCachedLockedSilhouette(
  mapId: string,
  data: LockedSilhouetteDraftData | undefined,
): void {
  if (!mapId) return;
  if (!data) {
    clearCachedLockedSilhouette(mapId);
    return;
  }
  memoryCache.set(mapId, data);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(storageKey(mapId), JSON.stringify(data));
    }
  } catch {
    // Ignore quota or storage-access failures; in-memory cache still preserves playtest round-trips.
  }
}

export function clearCachedLockedSilhouette(mapId: string): void {
  memoryCache.delete(mapId);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(storageKey(mapId));
    }
  } catch {
    // Ignore storage-access failures.
  }
}
