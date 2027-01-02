import { createContext, useContext, useMemo } from 'react';
import type { DisplayPrefs } from '../../utils/displayPrefs';

/** The display choices the map reads from Display Settings. */
export type MapOptionPrefs = Pick<DisplayPrefs, 'smoothZoom'>;

export type MapOptions = MapOptionPrefs;

/**
 * This player's map options, provided by App from their display preferences so the map's
 * camera reads them without props through every layer between. Outside a provider (hook and
 * component tests) the map jumps between zoom levels.
 */
export const MapOptionsContext = createContext<MapOptions>({
  smoothZoom: false,
});

export function useMapOptions(): MapOptions {
  return useContext(MapOptionsContext);
}

/** The context value for App: changes only when a map option does. */
export function useMapOptionsValue(prefs: DisplayPrefs): MapOptions {
  const { smoothZoom } = prefs;
  return useMemo(() => ({ smoothZoom }), [smoothZoom]);
}
