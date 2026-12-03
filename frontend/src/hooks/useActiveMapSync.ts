import { useEffect } from 'react';
import { DEFAULT_MAP_ID } from '../map/mapPackLoader';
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
  const targetMapId =
    viewMode === 'sandbox' || viewMode === 'multiplayer'
      ? mapId || DEFAULT_MAP_ID
      : DEFAULT_MAP_ID;

  useEffect(() => {
    let cancelled = false;
    void activateMapPack(targetMapId).catch(() => {
      if (!cancelled && targetMapId !== DEFAULT_MAP_ID) {
        void activateMapPack(DEFAULT_MAP_ID).catch(() => {});
      }
    });
    return () => {
      cancelled = true;
    };
  }, [targetMapId]);
}
