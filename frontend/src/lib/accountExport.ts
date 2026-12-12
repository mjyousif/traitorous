import type { AccountExport, ExportedPasskey } from '../types/accountExport';
import { apiUrl, readErrorDetail } from './api';
import { listPasskeys, passkeysSupported } from './passkeys';
import { authedFetch } from './supabase';

export const EXPORT_FILE_NAME = 'traitorous-my-data.json';

/**
 * The passkeys' names and dates, which only Supabase Auth's browser client lists. Never key
 * material. A failed read leaves them out rather than stopping the export.
 */
async function passkeyNames(): Promise<ExportedPasskey[] | undefined> {
  if (!passkeysSupported()) return undefined;
  const { passkeys } = await listPasskeys();
  return passkeys?.map((p) => ({
    name: p.friendly_name ?? null,
    created_at: p.created_at ?? null,
    last_used_at: p.last_used_at ?? null,
  }));
}

function saveFile(data: AccountExport): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = EXPORT_FILE_NAME;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * Downloads the signed-in player's data (`GET /api/account/export`, #693) as one JSON file.
 * Whose data it is comes from the token alone.
 */
export async function downloadOwnData(): Promise<{ error: string | null }> {
  try {
    const res = await authedFetch(apiUrl('/account/export'));
    if (!res.ok) {
      return {
        error: await readErrorDetail(res, 'Unable to export your data.'),
      };
    }
    const data = (await res.json()) as AccountExport;
    const passkeys = await passkeyNames();
    if (passkeys) data.account.passkeys = passkeys;
    saveFile(data);
    return { error: null };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Unable to export your data.',
    };
  }
}
