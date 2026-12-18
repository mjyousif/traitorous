import { createContext, useContext, useMemo } from 'react';
import type { DisplayPrefs } from '../../utils/displayPrefs';

/** The display choices the map's own options panel offers. */
export type MapOptionPrefs = Pick<DisplayPrefs, 'smoothZoom' | 'unitZoomScale'>;

export interface MapOptions extends MapOptionPrefs {
  /** Saves a change like the Display settings do, or undefined where nothing can save one. */
  onChange?: (change: Partial<MapOptionPrefs>) => void;
}

/**
 * This player's map options, provided by App from their display preferences so the map's
 * camera and the options button beside its zoom controls read them without props through
 * every layer between. Outside a provider (hook and component tests) the map jumps between
 * zoom levels and shows no options button.
 */
export const MapOptionsContext = createContext<MapOptions>({
  smoothZoom: false,
  unitZoomScale: 'map',
});

export function useMapOptions(): MapOptions {
  return useContext(MapOptionsContext);
}

/** The context value for App: changes only when a map option does. */
export function useMapOptionsValue(
  prefs: DisplayPrefs,
  onChange: (change: Partial<DisplayPrefs>) => void,
): MapOptions {
  const { smoothZoom, unitZoomScale } = prefs;
  return useMemo(
    () => ({ smoothZoom, unitZoomScale, onChange }),
    [smoothZoom, unitZoomScale, onChange],
  );
}
