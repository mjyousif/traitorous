import { useCallback, useEffect, useRef, useState } from 'react';
import { setMapTheme } from '../map/mapPackStore';
import {
  DEFAULT_DISPLAY_PREFS,
  DISPLAY_PREFS_STORAGE_KEY,
  type DisplayPrefs,
  readStoredDisplayPrefs,
  writeStoredDisplayPrefs,
} from '../utils/displayPrefs';

export interface UseDisplayPrefsResult {
  prefs: DisplayPrefs;
  updatePrefs: (change: Partial<DisplayPrefs>) => void;
}

/**
 * Holds the display preferences of this browser. A change applies at once and is saved in this
 * browser only; other open tabs follow it. Nothing is saved to or read from the account (#724, #726).
 */
export function useDisplayPrefs(): UseDisplayPrefsResult {
  const [prefs, setPrefs] = useState<DisplayPrefs>(
    () => readStoredDisplayPrefs() ?? DEFAULT_DISPLAY_PREFS,
  );

  const prefsRef = useRef<DisplayPrefs>(prefs);
  prefsRef.current = prefs;

  // Another tab changed the settings, or cleared site storage (key null)
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== DISPLAY_PREFS_STORAGE_KEY) {
        return;
      }
      const next = readStoredDisplayPrefs() ?? DEFAULT_DISPLAY_PREFS;
      prefsRef.current = next;
      setPrefs(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // The theme sits on <html> so portalled modals, toasts and the loading screen follow it,
  // and the map store draws each map in the look the theme asks for.
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    setMapTheme(prefs.theme);
  }, [prefs.theme]);

  const updatePrefs = useCallback((change: Partial<DisplayPrefs>) => {
    const next = { ...prefsRef.current, ...change };
    prefsRef.current = next;
    setPrefs(next);
    writeStoredDisplayPrefs(change);
  }, []);

  return { prefs, updatePrefs };
}
