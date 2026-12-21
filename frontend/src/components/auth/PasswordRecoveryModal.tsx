import { KeyRound, ShieldCheck, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import {
  MIN_PASSWORD_LEN,
  updateAccountPassword,
} from '../../lib/accountCredentials';
import { Modal, ModalCloseButton } from '../modal/Modal';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';
import authStyles from './AuthModal.module.css';

interface PasswordRecoveryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export const PasswordRecoveryModal: React.FC<PasswordRecoveryModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setNewPassword('');
      setConfirmPassword('');
      setError(null);
      setSubmitting(false);
    }
  }

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await updateAccountPassword(newPassword, confirmPassword);
      if (res.error) {
        setError(res.error);
        return;
      }
      onSuccess('Your password has been updated.');
      onClose();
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
        'aria-labelledby': 'password-recovery-title',
        'data-testid': 'password-recovery-modal',
      }}
    >
      <div className={authStyles.authModalHeader}>
        <div className={authStyles.authModalTitleRow}>
          <ShieldCheck size={20} className={authStyles.authShieldIcon} />
          <h2 id="password-recovery-title">Set a New Password</h2>
        </div>
        <ModalCloseButton
          onClick={onClose}
          disabled={submitting}
          aria-label="Close password recovery modal"
        >
          <X size={18} />
        </ModalCloseButton>
      </div>

      <p className={authStyles.forgotHint}>
        Choose a new password for your account (minimum {MIN_PASSWORD_LEN}{' '}
        characters).
      </p>

      <form onSubmit={handleSubmit} className={authStyles.authForm}>
        <div className={fieldStyles.field}>
          <label htmlFor="recovery-new-password">
            <KeyRound size={13} /> New Password
          </label>
          <input
            id="recovery-new-password"
            type="password"
            name="new_password"
            autoComplete="new-password"
            placeholder={`Minimum ${MIN_PASSWORD_LEN} characters`}
            required
            minLength={MIN_PASSWORD_LEN}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            disabled={submitting}
          />
        </div>

        <div className={fieldStyles.field}>
          <label htmlFor="recovery-confirm-password">
            <KeyRound size={13} /> Confirm New Password
          </label>
          <input
            id="recovery-confirm-password"
            type="password"
            name="confirm_password"
            autoComplete="new-password"
            placeholder="Re-enter your new password"
            required
            minLength={MIN_PASSWORD_LEN}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={submitting}
          />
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
          data-testid="password-recovery-submit-btn"
        >
          {submitting && <Spinner size={15} />}
          <span>{submitting ? 'Saving...' : 'Update Password'}</span>
        </Button>
      </form>
    </Modal>
  );
};
