import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchLegacyAccountDisplayPrefs } from '../lib/supabase';
import { setMapTheme } from '../map/mapPackStore';
import type { AuthUser } from '../types/diplomacy';
import {
  DEFAULT_DISPLAY_PREFS,
  DISPLAY_PREFS_STORAGE_KEY,
  type DisplayPrefs,
  readStoredDisplayPrefs,
  sanitizeDisplayPrefs,
  writeStoredDisplayPrefs,
} from '../utils/displayPrefs';

export interface UseDisplayPrefsResult {
  prefs: DisplayPrefs;
  updatePrefs: (change: Partial<DisplayPrefs>) => void;
}

/**
 * Holds the display preferences of this browser. A change applies at once and is saved in this
 * browser only; other open tabs follow it. Nothing is saved to the account (#724).
 *
 * Older versions kept a copy on the account. The first time someone signs in on a browser that
 * has no saved choice, that copy is carried over once, so existing players keep their look.
 */
export function useDisplayPrefs(user: AuthUser | null): UseDisplayPrefsResult {
  const [prefs, setPrefs] = useState<DisplayPrefs>(
    () => readStoredDisplayPrefs() ?? DEFAULT_DISPLAY_PREFS,
  );

  const prefsRef = useRef<DisplayPrefs>(prefs);
  prefsRef.current = prefs;
  const userRef = useRef<AuthUser | null>(user);
  userRef.current = user;
  const editsRef = useRef(0);

  // Read through userRef: `userId` is what makes a sign-in or account switch run this again.
  const userId = user?.id ?? null;

  useEffect(() => {
    const account = userRef.current;
    if (!account || readStoredDisplayPrefs() !== null) return;

    let cancelled = false;
    const editsAtStart = editsRef.current;

    fetchLegacyAccountDisplayPrefs(account).then(({ prefs: saved, error }) => {
      // A choice made here meanwhile, or in another tab, is newer than the account's copy
      if (
        cancelled ||
        error ||
        saved === null ||
        saved === undefined ||
        editsRef.current !== editsAtStart ||
        readStoredDisplayPrefs() !== null
      ) {
        return;
      }
      const carried = sanitizeDisplayPrefs(saved);
      prefsRef.current = carried;
      setPrefs(carried);
      writeStoredDisplayPrefs(carried);
    });

    return () => {
      cancelled = true;
    };
  }, [userId]);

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
    editsRef.current += 1;
    const next = { ...prefsRef.current, ...change };
    prefsRef.current = next;
    setPrefs(next);
    writeStoredDisplayPrefs(change);
  }, []);

  return { prefs, updatePrefs };
}
