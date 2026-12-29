import { useEffect, useState } from 'react';
import { authedFetch } from '../lib/supabase';
import { DEFAULT_MAP_ID, setPackFetch } from '../map/mapPackLoader';
import { activateMapPack } from '../map/mapPackStore';
import { isBoardView, type ViewMode } from '../utils/viewMode';

/**
 * Keeps the active workspace Map Pack synchronized with the currently opened board's `map_id`
 * without unmounting `<App />`. Returns to the default map pack in the lobby. Display Settings
 * keeps the map the player came from, so it offers that map's looks.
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
  const [cameFrom, setCameFrom] = useState(DEFAULT_MAP_ID);
  const ownMapId = isBoardView(viewMode)
    ? mapId || DEFAULT_MAP_ID
    : DEFAULT_MAP_ID;
  const targetMapId = viewMode === 'display' ? cameFrom : ownMapId;
  if (viewMode !== 'display' && cameFrom !== ownMapId) setCameFrom(ownMapId);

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
