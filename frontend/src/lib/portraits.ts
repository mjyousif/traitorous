import { apiFetch, readErrorDetail } from './api';

/** Choose a bundled WWI leader portrait as the profile picture (null clears it). */
export async function saveAccountPortrait(
  portraitId: string | null,
): Promise<{ avatarUrl: string | null; error: string | null }> {
  try {
    const res = await apiFetch('/account/portrait', {
      method: 'PUT',
      json: { portrait_id: portraitId },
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
    const res = await apiFetch('/users/me/profile');
    if (!res.ok) return null;
    const body = (await res.json()) as { avatar_url?: string | null };
    return body.avatar_url ?? null;
  } catch {
    return null;
  }
}
