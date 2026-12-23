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

/** The signed-in user's stored profile, or null when it cannot be read. */
async function loadOwnProfile(): Promise<{
  avatar_url?: string | null;
  display_name?: string;
} | null> {
  try {
    const res = await apiFetch('/users/me/profile');
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** The signed-in user's stored `avatar_url`, or null. */
export async function loadOwnAvatarUrl(): Promise<string | null> {
  return (await loadOwnProfile())?.avatar_url ?? null;
}

/** The username other players see for the signed-in user, or null when it cannot be read. */
export async function loadOwnDisplayName(): Promise<string | null> {
  return (await loadOwnProfile())?.display_name || null;
}
