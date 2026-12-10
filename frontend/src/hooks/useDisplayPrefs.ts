import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchAccountDisplayPrefs,
  saveAccountDisplayPrefs,
} from '../lib/supabase';
import { setMapTheme } from '../map/mapPackStore';
import type { AuthUser } from '../types/diplomacy';
import {
  DEFAULT_DISPLAY_PREFS,
  type DisplayPrefs,
  readStoredDisplayPrefs,
  resolveSignInPrefs,
  writeStoredDisplayPrefs,
} from '../utils/displayPrefs';
import {
  clearDisplayPrefsUnsaved,
  markDisplayPrefsUnsaved,
  readUnsavedDisplayPrefsAccount,
} from '../utils/unsavedDisplayPrefs';

/** Where the current choice is saved, which the settings menu tells the player. */
export type DisplayPrefsSaveState = 'device' | 'saving' | 'account' | 'failed';

const ACCOUNT_SAVE_DELAY_MS = 600;

export interface UseDisplayPrefsResult {
  prefs: DisplayPrefs;
  saveState: DisplayPrefsSaveState;
  updatePrefs: (change: Partial<DisplayPrefs>) => void;
}

/**
 * Holds this player's display preferences. A change applies at once and is saved
 * on the device right away, then to the account after a short delay so clicking
 * through the options doesn't send a request per click. Until that save lands the device
 * copy is marked unsaved, so a reload in the meantime keeps it over the account's older
 * copy, and hiding the page sends the waiting save at once.
 */
export function useDisplayPrefs(user: AuthUser | null): UseDisplayPrefsResult {
  const [prefs, setPrefs] = useState<DisplayPrefs>(
    () => readStoredDisplayPrefs() ?? DEFAULT_DISPLAY_PREFS,
  );
  const [saveState, setSaveState] = useState<DisplayPrefsSaveState>('device');

  const prefsRef = useRef<DisplayPrefs>(prefs);
  prefsRef.current = prefs;
  const userRef = useRef<AuthUser | null>(user);
  userRef.current = user;
  const editsRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSaveRef = useRef<{
    account: AuthUser;
    value: DisplayPrefs;
  } | null>(null);

  const saveToAccount = useCallback(
    async (account: AuthUser, value: DisplayPrefs) => {
      setSaveState('saving');
      const editsAtSave = editsRef.current;
      const { error } = await saveAccountDisplayPrefs(account, value);
      // The account now holds the device's latest choice, unless it changed again meanwhile
      if (!error && editsRef.current === editsAtSave) {
        clearDisplayPrefsUnsaved(account.id);
      }
      // Ignore the result if the player has since signed out or switched accounts
      if (userRef.current?.id === account.id) {
        setSaveState(error ? 'failed' : 'account');
      }
    },
    [],
  );

  // Signing in, out or into another account reads that account again.
  const userId = user?.id ?? null;

  useEffect(() => {
    const account = userRef.current;
    if (!account) {
      setSaveState('device');
      return;
    }

    let cancelled = false;
    const editsAtStart = editsRef.current;
    setSaveState('saving');

    fetchAccountDisplayPrefs(account).then(({ prefs: accountPrefs, error }) => {
      if (cancelled) return;
      if (error) {
        // A failed read must not be mistaken for an empty account, so nothing is uploaded
        setSaveState('failed');
        return;
      }

      const { apply, upload } = resolveSignInPrefs({
        accountPrefs,
        devicePrefs: readStoredDisplayPrefs(),
        editedDuringFetch: editsRef.current !== editsAtStart,
        unsavedOnDevice: readUnsavedDisplayPrefsAccount() === account.id,
      });

      if (apply) {
        setPrefs(apply);
        writeStoredDisplayPrefs(apply);
      }
      if (upload) {
        void saveToAccount(account, upload);
      } else {
        clearDisplayPrefsUnsaved(account.id);
        setSaveState('account');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [userId, saveToAccount]);

  // Leaving or hiding the page sends a waiting save now rather than after the delay
  useEffect(() => {
    const flush = () => {
      const pending = pendingSaveRef.current;
      if (!saveTimerRef.current || !pending) return;
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      pendingSaveRef.current = null;
      void saveToAccount(pending.account, pending.value);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [saveToAccount]);

  // The theme sits on <html> so portalled modals, toasts and the loading screen follow it,
  // and the map store draws each map in the look the theme asks for.
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    setMapTheme(prefs.theme);
  }, [prefs.theme]);

  const updatePrefs = useCallback(
    (change: Partial<DisplayPrefs>) => {
      editsRef.current += 1;
      const next = { ...prefsRef.current, ...change };
      prefsRef.current = next;
      setPrefs(next);
      writeStoredDisplayPrefs(next);

      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      const account = userRef.current;
      if (account) {
        markDisplayPrefsUnsaved(account.id);
        setSaveState('saving');
        pendingSaveRef.current = { account, value: next };
        saveTimerRef.current = setTimeout(() => {
          saveTimerRef.current = null;
          pendingSaveRef.current = null;
          void saveToAccount(account, next);
        }, ACCOUNT_SAVE_DELAY_MS);
      }
    },
    [saveToAccount],
  );

  return { prefs, saveState, updatePrefs };
}
