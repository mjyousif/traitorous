import { AlertTriangle, Trash2 } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { deleteOwnAccount } from '../../lib/accountDeletion';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';
import styles from './DeleteAccountSection.module.css';

/** The word a player types before the delete button wakes up. */
export const DELETE_CONFIRM_WORD = 'DELETE';

export interface DeleteAccountSectionProps {
  userId: string;
  /** Called once the server has deleted the account and the local session is gone. */
  onDeleted: () => void;
}

/**
 * Account Settings' Delete Account card (#591). Deleting asks twice: the button opens a panel
 * saying what happens to the player's games, and the final button only works once they type
 * DELETE. The server decides who is deleted from the token, never from anything sent here.
 */
export const DeleteAccountSection: React.FC<DeleteAccountSectionProps> = ({
  userId,
  onDeleted,
}) => {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmed = typed.trim() === DELETE_CONFIRM_WORD;

  const close = () => {
    setOpen(false);
    setTyped('');
    setError(null);
  };

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmed || deleting) return;
    setDeleting(true);
    setError(null);
    const { error: failure } = await deleteOwnAccount(userId);
    if (failure) {
      setError(failure);
      setDeleting(false);
      return;
    }
    onDeleted();
  };

  return (
    <section
      className={styles.dangerCard}
      aria-label="Delete Account"
      data-testid="delete-account-section"
    >
      <div className={styles.headerRow}>
        <div>
          <h2 className={styles.title}>Delete Account</h2>
          <p className={styles.hint}>
            Permanently delete your account, username and portrait. This cannot
            be undone.
          </p>
        </div>
        {!open && (
          <Button
            variant="danger-soft"
            onClick={() => setOpen(true)}
            data-testid="delete-account-open-btn"
          >
            <Trash2 size={14} />
            <span>Delete Account</span>
          </Button>
        )}
      </div>

      {open && (
        <form
          className={styles.confirmPanel}
          onSubmit={handleDelete}
          autoComplete="off"
          data-testid="delete-account-confirm"
        >
          <ul className={styles.consequences}>
            <li>
              In matches still being played, your powers are left in Civil
              Disorder and the other players carry on.
            </li>
            <li>
              Finished games keep your seat and results under the name "Former
              envoy", so other players' histories and statistics stay whole.
            </li>
            <li>Sandboxes you saved are deleted.</li>
            <li>
              To keep a copy of your games and messages, use Download My Data
              first.
            </li>
          </ul>

          <div className={fieldStyles.field}>
            <label htmlFor="delete-account-confirm-input">
              Type{' '}
              <span className={styles.confirmWord}>{DELETE_CONFIRM_WORD}</span>{' '}
              to confirm
            </label>
            <input
              id="delete-account-confirm-input"
              type="text"
              autoComplete="off"
              data-lpignore="true"
              data-1p-ignore="true"
              data-form-type="other"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              disabled={deleting}
              data-testid="delete-account-confirm-input"
            />
          </div>

          {error && (
            <div className={fieldStyles.errorAlert} role="alert">
              <AlertTriangle size={14} />
              <span>{error}</span>
            </div>
          )}

          <div className={styles.actions}>
            <Button
              variant="ghost"
              onClick={close}
              disabled={deleting}
              data-testid="delete-account-cancel-btn"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={!confirmed || deleting}
              data-testid="delete-account-submit-btn"
            >
              {deleting ? <Spinner size={14} /> : <Trash2 size={14} />}
              <span>{deleting ? 'Deleting...' : 'Delete My Account'}</span>
            </Button>
          </div>
        </form>
      )}
    </section>
  );
};
