import { useEffect } from 'react';
import { authedFetch } from '../lib/supabase';
import { DEFAULT_MAP_ID, setPackFetch } from '../map/mapPackLoader';
import { activateMapPack } from '../map/mapPackStore';
import type { ViewMode } from '../utils/viewMode';

/**
 * Keeps the active workspace Map Pack synchronized with the currently opened board's `map_id`
 * without unmounting `<App />`. Returns to the default map pack in the lobby.
 */
export function useActiveMapSync(
  viewMode: ViewMode,
  mapId: string | undefined,
): void {
  const skip =
    viewMode === 'studio' ||
    viewMode === 'privacy' ||
    viewMode === 'terms' ||
    viewMode === 'settings' ||
    viewMode === 'notifications';
  const targetMapId =
    viewMode === 'sandbox' || viewMode === 'multiplayer'
      ? mapId || DEFAULT_MAP_ID
      : DEFAULT_MAP_ID;

  useEffect(() => {
    setPackFetch(authedFetch);
    if (skip) return;
    let cancelled = false;
    void activateMapPack(targetMapId).catch(() => {
      if (!cancelled && targetMapId !== DEFAULT_MAP_ID) {
        void activateMapPack(DEFAULT_MAP_ID).catch(() => {});
      }
    });
    return () => {
      cancelled = true;
    };
  }, [skip, targetMapId]);
}
