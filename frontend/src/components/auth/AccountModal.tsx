import { Lock, LogOut, ShieldCheck, User as UserIcon, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { passkeysSupported } from '../../lib/passkeys';
import { updateAccountDisplayName } from '../../lib/supabase';
import type { AuthUser } from '../../types/diplomacy';
import { Modal, ModalCloseButton } from '../modal/Modal';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import styles from './AccountModal.module.css';
import authStyles from './AuthModal.module.css';
import { PasskeysSection } from './PasskeysSection';
import { PortraitPicker } from './PortraitPicker';

interface AccountModalProps {
  isOpen: boolean;
  user: AuthUser | null;
  onboarding?: boolean;
  onClose: () => void;
  onUpdated: (user: AuthUser, message?: string) => void;
  onSignOut: () => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  isOpen,
  user,
  onboarding = false,
  onClose,
  onUpdated,
  onSignOut,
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
          <h2 id="account-modal-title">
            {onboarding ? 'Choose Your Public Username' : 'Account Settings'}
          </h2>
        </div>
        <ModalCloseButton onClick={onClose} aria-label="Close account modal">
          <X size={18} />
        </ModalCloseButton>
      </div>

      {onboarding && (
        <div className={authStyles.authReasonBanner}>
          Pick a public username so other players do not see your real name or
          email. If you skip this step, your name stays &ldquo;Envoy&rdquo;.
        </div>
      )}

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
          <UserIcon size={15} />
          <span>
            {submitting
              ? 'Saving...'
              : onboarding
                ? 'Set Username'
                : 'Save Username'}
          </span>
        </Button>
      </form>

      {!onboarding && (
        <PortraitPicker onChanged={(msg) => onUpdated(user, msg)} />
      )}

      {/* Outside the form, so a passkey button never submits the username. */}
      {!onboarding && passkeysSupported() && <PasskeysSection />}

      {!onboarding && (
        <Button
          variant="danger-soft"
          fullWidth
          className={styles.accountSignoutBtn}
          onClick={() => {
            onClose();
            onSignOut();
          }}
          disabled={submitting}
        >
          <LogOut size={14} />
          <span>Sign Out</span>
        </Button>
      )}
    </Modal>
  );
};
