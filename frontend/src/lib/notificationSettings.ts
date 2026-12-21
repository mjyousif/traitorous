import { apiUrl, readErrorDetail } from './api';
import { authedFetch } from './supabase';

/**
 * The signed-in player's turn-email setting (#494). Mirrors `NotificationSettingsResponse` in
 * `backend/domain/requests.py`. `delivery_enabled` says whether this server sends turn emails at
 * all (it needs a Resend key); the setting is kept either way.
 */
export interface NotificationSettings {
  email_on_adjudication: boolean;
  delivery_enabled: boolean;
}

type Result = { settings: NotificationSettings | null; error: string | null };

async function read(res: Response, fallback: string): Promise<Result> {
  if (!res.ok) {
    return { settings: null, error: await readErrorDetail(res, fallback) };
  }
  return { settings: (await res.json()) as NotificationSettings, error: null };
}

export async function loadNotificationSettings(): Promise<Result> {
  try {
    const res = await authedFetch(apiUrl('/notifications/settings'));
    return await read(res, 'Unable to load email settings.');
  } catch (err) {
    return {
      settings: null,
      error: err instanceof Error ? err.message : 'Email settings unavailable.',
    };
  }
}

export async function saveEmailOnAdjudication(
  enabled: boolean,
): Promise<Result> {
  try {
    const res = await authedFetch(apiUrl('/notifications/settings'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email_on_adjudication: enabled }),
    });
    return await read(res, 'Unable to save your email setting.');
  } catch (err) {
    return {
      settings: null,
      error: err instanceof Error ? err.message : 'Email settings unavailable.',
    };
  }
}
