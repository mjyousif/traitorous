import type { StudioMapListResponse } from '../utils/studio/studioTypes';
import { apiFetch } from './api';

let preloadedLibrary: Promise<StudioMapListResponse | null> | null = null;

/**
 * Starts downloading the lazy `MapStudioPage` chunk and `/api/studio/maps` in parallel
 * so Studio's library is already in flight while the JS chunk parses.
 */
export function preloadStudio(): void {
  void import('../components/studio/MapStudioPage');
  if (!preloadedLibrary) {
    preloadedLibrary = apiFetch('/studio/maps')
      .then(async (res) =>
        res.ok ? ((await res.json()) as StudioMapListResponse) : null,
      )
      .catch(() => null);
  }
}

/** Returns and clears the in-flight preloaded library request, if `preloadStudio` started one. */
export function consumePreloadedStudioLibrary(): Promise<StudioMapListResponse | null> | null {
  const pending = preloadedLibrary;
  preloadedLibrary = null;
  return pending;
}
