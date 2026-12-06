import { Lock, ShieldCheck, User as UserIcon, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { updateAccountDisplayName } from '../../lib/supabase';
import type { AuthUser } from '../../types/diplomacy';
import { Modal, ModalCloseButton } from '../modal/Modal';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';
import styles from './AccountModal.module.css';
import authStyles from './AuthModal.module.css';

interface AccountModalProps {
  isOpen: boolean;
  user: AuthUser | null;
  onClose: () => void;
  onUpdated: (user: AuthUser, message?: string) => void;
}

/**
 * First-time username onboarding modal shown automatically after initial sign-up when a user
 * does not yet have a public handle (`needsUsernameSetup`).
 */
export const AccountModal: React.FC<AccountModalProps> = ({
  isOpen,
  user,
  onClose,
  onUpdated,
}) => {
  const [displayName, setDisplayName] = useState(
    user?.needsUsernameSetup ? '' : (user?.displayName ?? ''),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [shownWith, setShownWith] = useState({
    isOpen,
    userId: user?.id ?? null,
  });
  if (shownWith.isOpen !== isOpen || shownWith.userId !== (user?.id ?? null)) {
    setShownWith({ isOpen, userId: user?.id ?? null });
    if (isOpen) {
      setDisplayName(user?.needsUsernameSetup ? '' : (user?.displayName ?? ''));
      setError(null);
      setSubmitting(false);
    }
  }

  if (!isOpen || !user) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await updateAccountDisplayName(user, displayName);
      if (res.user) {
        onUpdated(
          res.user,
          res.error ?? `Username updated to ${res.user.displayName}.`,
        );
        if (!res.error) {
          onClose();
        } else {
          setError(res.error);
        }
      } else {
        setError(res.error || 'Unable to update username.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      onBackdropClick={submitting ? undefined : onClose}
      onEscape={submitting ? undefined : onClose}
      cardClassName={authStyles.authModalCard}
      cardProps={{
        role: 'dialog',
        'aria-modal': true,
        'aria-labelledby': 'account-modal-title',
      }}
    >
      <div className={authStyles.authModalHeader}>
        <div className={authStyles.authModalTitleRow}>
          <ShieldCheck size={20} className={authStyles.authShieldIcon} />
          <h2 id="account-modal-title">Choose Your Public Username</h2>
        </div>
        <ModalCloseButton onClick={onClose} aria-label="Close account modal">
          <X size={18} />
        </ModalCloseButton>
      </div>

      <div className={authStyles.authReasonBanner}>
        Pick a public username so other players do not see your real name or
        email. If you skip this step, your name stays &ldquo;Envoy&rdquo;.
      </div>

      <form
        className={authStyles.authForm}
        onSubmit={handleSubmit}
        autoComplete="off"
      >
        <div className={fieldStyles.field}>
          <span className={styles.accountFieldLabel}>
            Signed-in Email (Private)
          </span>
          <div
            className={styles.accountReadonlyValue}
            data-testid="account-email"
          >
            <Lock size={13} />
            <span>{user.email ?? 'No email on file'}</span>
          </div>
        </div>

        <div className={fieldStyles.field}>
          <label htmlFor="account-handle">Public Username</label>
          <input
            id="account-handle"
            name="public_handle"
            type="text"
            autoComplete="off"
            data-lpignore="true"
            data-1p-ignore="true"
            data-bwignore="true"
            data-form-type="other"
            placeholder="e.g. Metternich, IronChancellor"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            minLength={2}
            maxLength={24}
            required
            autoFocus
          />
          <span>
            2–24 characters. Shown in lobbies, room cards, and game standings.
          </span>
        </div>

        {error && (
          <div className={fieldStyles.errorAlert} role="alert">
            {error}
          </div>
        )}

        <Button
          type="submit"
          variant="primary"
          className={authStyles.authSubmitBtn}
          disabled={submitting}
        >
          {submitting ? <Spinner size={15} /> : <UserIcon size={15} />}
          <span>{submitting ? 'Saving...' : 'Set Username'}</span>
        </Button>
      </form>
    </Modal>
  );
};
