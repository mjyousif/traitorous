/**
 * Marks that this device's display preferences hold a change the signed-in account has not
 * received yet. The account save waits a moment (see `useDisplayPrefs`), so a reload or a
 * closed tab in that window would otherwise let the account's older copy win on the next
 * load. The marker names the account, so one account's change is never pushed onto another.
 */

const UNSAVED_KEY = 'traitorous_unsaved_display_prefs';

/** The id of the account this device's choice has not reached yet, or null. */
export function readUnsavedDisplayPrefsAccount(): string | null {
  try {
    return localStorage.getItem(UNSAVED_KEY);
  } catch {
    return null;
  }
}

export function markDisplayPrefsUnsaved(userId: string): void {
  try {
    localStorage.setItem(UNSAVED_KEY, userId);
  } catch {
    // Private windows can refuse storage. The delayed save still runs while the page is open.
  }
}

/** Clears the marker, but only if it names this account. */
export function clearDisplayPrefsUnsaved(userId: string): void {
  try {
    if (localStorage.getItem(UNSAVED_KEY) === userId) {
      localStorage.removeItem(UNSAVED_KEY);
    }
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}
