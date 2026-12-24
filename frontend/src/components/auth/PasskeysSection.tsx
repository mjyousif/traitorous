import { KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import {
  deletePasskey,
  listPasskeys,
  PASSKEY_NAME_MAX_LENGTH,
  type Passkey,
  registerPasskey,
  renamePasskey,
} from '../../lib/passkeys';
import { useConfirm } from '../modal/ConfirmModal';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';
import styles from './PasskeysSection.module.css';

function formatDate(iso: string | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString();
}

/**
 * The "Passkeys" part of Account Settings: lists the signed-in player's passkeys and lets them
 * add one for this device, rename one or remove one. Shown only when passkeys are available
 * (`passkeysSupported()`), which the caller checks.
 */
export const PasskeysSection: React.FC = () => {
  const { confirm, confirmModal } = useConfirm();
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<
    | { kind: 'add' }
    | { kind: 'rename'; id: string }
    | { kind: 'delete'; id: string }
    | null
  >(null);
  const busy = busyAction !== null;
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const res = await listPasskeys();
    // A failed read keeps whatever was shown before; it says nothing about the account.
    if (res.passkeys) setPasskeys(res.passkeys);
    setError(res.error);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async () => {
    setError(null);
    setNotice(null);
    setBusyAction({ kind: 'add' });
    try {
      const res = await registerPasskey();
      if (res.passkey) {
        setNotice('Passkey added. You can use it to sign in on this device.');
        await load();
      } else if (!res.cancelled && res.error) {
        setError(res.error);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const startEdit = (passkey: Passkey) => {
    setEditingId(passkey.id);
    setEditName(passkey.friendly_name ?? '');
    setError(null);
    setNotice(null);
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId) return;
    setBusyAction({ kind: 'rename', id: editingId });
    try {
      const res = await renamePasskey(editingId, editName);
      if (res.error) {
        setError(res.error);
        return;
      }
      setEditingId(null);
      await load();
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async (passkey: Passkey, event: React.MouseEvent) => {
    const isLast = (passkeys?.length ?? 0) <= 1;
    const name = passkey.friendly_name || 'this passkey';
    const ok = await confirm(
      {
        title: 'Remove passkey?',
        message: isLast
          ? `Remove ${name}? It is your only passkey, so you will need your email, password or Google/Discord to sign in.`
          : `Remove ${name}? It will no longer sign you in.`,
        confirmLabel: 'Remove',
      },
      event,
    );
    if (!ok) return;
    setError(null);
    setNotice(null);
    setBusyAction({ kind: 'delete', id: passkey.id });
    try {
      const res = await deletePasskey(passkey.id);
      if (res.error) setError(res.error);
      else setNotice('Passkey removed.');
      await load();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section
      className={styles.passkeysSection}
      aria-labelledby="account-passkeys-title"
      data-testid="account-passkeys"
    >
      <h3 id="account-passkeys-title" className={styles.passkeysTitle}>
        Passkeys
      </h3>
      <p className={styles.passkeysHint}>
        Sign in with your fingerprint, face or device PIN instead of a password.
      </p>

      {loading && passkeys === null ? (
        <p className={styles.passkeysLoading} role="status">
          <Spinner size={14} />
          <span>Loading passkeys…</span>
        </p>
      ) : passkeys && passkeys.length === 0 ? (
        <p className={styles.passkeysEmpty}>
          No passkeys yet. Add one to sign in without a password on this device.
        </p>
      ) : passkeys ? (
        <ul className={styles.passkeysList}>
          {passkeys.map((passkey) => (
            <li key={passkey.id} className={styles.passkeyRow}>
              {editingId === passkey.id ? (
                <form
                  className={styles.passkeyRename}
                  onSubmit={handleRename}
                  aria-label="Rename passkey"
                >
                  <input
                    className={styles.passkeyRenameInput}
                    aria-label="Passkey name"
                    value={editName}
                    maxLength={PASSKEY_NAME_MAX_LENGTH}
                    onChange={(e) => setEditName(e.target.value)}
                    disabled={busy}
                    autoFocus
                  />
                  <Button type="submit" size="sm" disabled={busy}>
                    {busyAction?.kind === 'rename' &&
                      busyAction.id === passkey.id && <Spinner size={12} />}
                    <span>Save</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setEditingId(null)}
                    disabled={busy}
                  >
                    Cancel
                  </Button>
                </form>
              ) : (
                <>
                  <KeyRound size={14} className={styles.passkeyIcon} />
                  <div className={styles.passkeyInfo}>
                    <span className={styles.passkeyName}>
                      {passkey.friendly_name || 'Unnamed passkey'}
                    </span>
                    <span className={styles.passkeyMeta}>
                      Added {formatDate(passkey.created_at) ?? 'unknown'}
                      {' · '}
                      {formatDate(passkey.last_used_at)
                        ? `Last used ${formatDate(passkey.last_used_at)}`
                        : 'Never used'}
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => startEdit(passkey)}
                    disabled={busy}
                    aria-label={`Rename ${passkey.friendly_name || 'passkey'}`}
                  >
                    <Pencil size={13} />
                  </Button>
                  <Button
                    size="sm"
                    variant="danger-soft"
                    onClick={(e) => handleDelete(passkey, e)}
                    disabled={busy}
                    aria-label={`Remove ${passkey.friendly_name || 'passkey'}`}
                  >
                    {busyAction?.kind === 'delete' &&
                    busyAction.id === passkey.id ? (
                      <Spinner size={13} />
                    ) : (
                      <Trash2 size={13} />
                    )}
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {error && (
        <div className={fieldStyles.errorAlert} role="alert">
          {error}
        </div>
      )}
      {notice && (
        <p className={styles.passkeysNotice} role="status">
          {notice}
        </p>
      )}

      <div>
        <Button
          variant="secondary"
          onClick={handleAdd}
          disabled={busy || loading}
          data-testid="account-passkey-add"
        >
          {busyAction?.kind === 'add' ? (
            <Spinner size={15} />
          ) : (
            <Plus size={15} />
          )}
          <span>
            {busyAction?.kind === 'add'
              ? 'Waiting for your device…'
              : 'Add a passkey'}
          </span>
        </Button>
      </div>

      {confirmModal}
    </section>
  );
};
