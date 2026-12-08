import type { ConfirmOptions } from '../components/modal/ConfirmModal';
import { apiFetch } from '../lib/api';

export async function confirmAndDeleteLocalSandbox(opts: {
  activeGameId: string;
  confirm: (
    options: ConfirmOptions,
    event?: { shiftKey?: boolean } | null,
  ) => Promise<boolean>;
  event?: React.MouseEvent;
}): Promise<boolean> {
  const ok = await opts.confirm(
    {
      title: 'Delete this sandbox?',
      message: 'The draft is deleted and you go back to the lobby.',
      confirmLabel: 'Delete sandbox',
    },
    opts.event,
  );
  if (!ok) return false;
  if (opts.activeGameId && !opts.activeGameId.startsWith('local_')) {
    await apiFetch(`/games/${encodeURIComponent(opts.activeGameId)}`, {
      method: 'DELETE',
    }).catch(() => {});
  }
  return true;
}
