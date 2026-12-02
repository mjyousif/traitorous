import { apiUrl, readErrorDetail } from './api';
import { authedFetch } from './supabase';

/** Choose a bundled WWI leader portrait as the profile picture (null clears it). */
export async function saveAccountPortrait(
  portraitId: string | null,
): Promise<{ avatarUrl: string | null; error: string | null }> {
  try {
    const res = await authedFetch(apiUrl('/account/portrait'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ portrait_id: portraitId }),
    });
    if (!res.ok) {
      return {
        avatarUrl: null,
        error: await readErrorDetail(res, 'Unable to save portrait.'),
      };
    }
    const body = (await res.json()) as { avatar_url: string | null };
    return { avatarUrl: body.avatar_url, error: null };
  } catch (err) {
    return {
      avatarUrl: null,
      error: err instanceof Error ? err.message : 'Portrait unavailable.',
    };
  }
}

/** The signed-in user's stored `avatar_url`, or null. */
export async function loadOwnAvatarUrl(): Promise<string | null> {
  try {
    const res = await authedFetch(
      `${apiUrl('/users/me/profile')}?page=1&page_size=1`,
    );
    if (!res.ok) return null;
    const body = (await res.json()) as { avatar_url?: string | null };
    return body.avatar_url ?? null;
  } catch {
    return null;
  }
}
