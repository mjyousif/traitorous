import { apiUrl, readErrorDetail } from './api';
import { authedFetch, forgetLocalSession } from './supabase';

/** What `DELETE /api/account` answers (`DeleteAccountResponse` in `backend/domain/requests.py`). */
export interface DeleteAccountResponse {
  status: string;
  vacated_games: number;
  detached_games: number;
  deleted_games: number;
}

/**
 * Browser storage that belongs to one account rather than to this device: the account's copy of
 * its display settings, the mark saying this device's settings have yet to reach it, and the
 * press read marks of its seats. Device settings (the guest's display settings, sidebar widths,
 * compact orders) stay.
 */
const ACCOUNT_KEY_PREFIXES = ['traitorous_press_read_'];

export function clearAccountStorage(userId: string): void {
  try {
    const doomed: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        key === `traitorous_display_prefs_${userId}` ||
        (key === 'traitorous_unsaved_display_prefs' &&
          localStorage.getItem(key) === userId) ||
        ACCOUNT_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))
      ) {
        doomed.push(key);
      }
    }
    for (const key of doomed) localStorage.removeItem(key);
  } catch {
    // Storage may be unavailable (private mode); there is then nothing to clear.
  }
}

/**
 * Deletes the signed-in player's account. The server takes who to delete from the token alone.
 * On success the local session is dropped too, since its token names an account that is gone.
 */
export async function deleteOwnAccount(
  userId: string,
): Promise<{ result: DeleteAccountResponse | null; error: string | null }> {
  try {
    const res = await authedFetch(apiUrl('/account'), { method: 'DELETE' });
    if (!res.ok) {
      return {
        result: null,
        error: await readErrorDetail(res, 'Unable to delete your account.'),
      };
    }
    const result = (await res.json()) as DeleteAccountResponse;
    await forgetLocalSession();
    clearAccountStorage(userId);
    return { result, error: null };
  } catch (err) {
    return {
      result: null,
      error: err instanceof Error ? err.message : 'Account unavailable.',
    };
  }
}
