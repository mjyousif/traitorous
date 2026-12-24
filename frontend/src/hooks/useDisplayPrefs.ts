import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setMapTheme } from '../map/mapPackStore';
import {
  DEFAULT_DISPLAY_PREFS,
  DISPLAY_PREFS_STORAGE_KEY,
  type DisplayPrefs,
  readStoredDisplayPrefs,
  writeStoredDisplayPrefs,
} from '../utils/displayPrefs';
import { shownTheme } from '../utils/themeFlags';

export interface UseDisplayPrefsResult {
  prefs: DisplayPrefs;
  updatePrefs: (change: Partial<DisplayPrefs>) => void;
}

/**
 * Holds the display preferences of this browser. A change applies at once and is saved in this
 * browser only; other open tabs follow it. Nothing is saved to or read from the account (#724, #726).
 *
 * `aeroTheme` is the server's Frutiger Aero flag. While it is off, `prefs.theme` is the default in
 * place of a saved Aero, and the saved choice stays as it is.
 */
export function useDisplayPrefs(aeroTheme = false): UseDisplayPrefsResult {
  const [savedPrefs, setPrefs] = useState<DisplayPrefs>(
    () => readStoredDisplayPrefs() ?? DEFAULT_DISPLAY_PREFS,
  );

  const prefsRef = useRef<DisplayPrefs>(savedPrefs);
  prefsRef.current = savedPrefs;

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

  const prefs = useMemo<DisplayPrefs>(() => {
    const theme = shownTheme(savedPrefs.theme, aeroTheme);
    return theme === savedPrefs.theme ? savedPrefs : { ...savedPrefs, theme };
  }, [savedPrefs, aeroTheme]);

  // The theme sits on <html> so portalled modals, toasts and the loading screen follow it,
  // and the map store draws each map in the look the theme and the player's pick ask for.
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    setMapTheme(prefs.theme, prefs.mapLook);
  }, [prefs.theme, prefs.mapLook]);

  const updatePrefs = useCallback((change: Partial<DisplayPrefs>) => {
    const next = { ...prefsRef.current, ...change };
    prefsRef.current = next;
    setPrefs(next);
    writeStoredDisplayPrefs(change);
  }, []);

  return { prefs, updatePrefs };
}
