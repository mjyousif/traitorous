import type {
  NotificationSettings,
  UpdateNotificationSettings,
} from '../types/notifications';
import { apiFetch, readErrorDetail } from './api';

export type { NotificationSettings, UpdateNotificationSettings };

type Result = { settings: NotificationSettings | null; error: string | null };

async function read(res: Response, fallback: string): Promise<Result> {
  if (!res.ok) {
    return { settings: null, error: await readErrorDetail(res, fallback) };
  }
  return { settings: (await res.json()) as NotificationSettings, error: null };
}

export async function loadNotificationSettings(): Promise<Result> {
  try {
    const res = await apiFetch('/notifications/settings');
    return await read(res, 'Unable to load notification settings.');
  } catch (err) {
    return {
      settings: null,
      error:
        err instanceof Error
          ? err.message
          : 'Notification settings unavailable.',
    };
  }
}

export async function saveNotificationSettings(
  update: UpdateNotificationSettings,
): Promise<Result> {
  try {
    const res = await apiFetch('/notifications/settings', {
      method: 'PUT',
      json: update,
    });
    return await read(res, 'Unable to save your notification settings.');
  } catch (err) {
    return {
      settings: null,
      error:
        err instanceof Error
          ? err.message
          : 'Notification settings unavailable.',
    };
  }
}

export async function saveEmailOnAdjudication(
  enabled: boolean,
): Promise<Result> {
  return saveNotificationSettings({ email_on_adjudication: enabled });
}

export async function saveNotificationTimezone(
  timezone: string | null,
): Promise<Result> {
  return saveNotificationSettings({ timezone });
}
