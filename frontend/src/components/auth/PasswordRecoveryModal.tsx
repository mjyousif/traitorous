import type React from 'react';
import { useState } from 'react';
import {
  MIN_PASSWORD_LEN,
  updateAccountPassword,
} from '../../lib/accountCredentials';
import { Modal, ModalFooter } from '../modal/Modal';
import { ModalBody, ModalHeader } from '../modal/ModalPrimitives';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';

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
      size="sm"
      onBackdropClick={submitting ? undefined : onClose}
      onEscape={submitting ? undefined : onClose}
      cardProps={{
        role: 'dialog',
        'aria-modal': true,
        'aria-labelledby': 'password-recovery-title',
        'data-testid': 'password-recovery-modal',
      }}
    >
      <ModalHeader
        title="Set a new password"
        titleId="password-recovery-title"
        subtitle={`Minimum ${MIN_PASSWORD_LEN} characters.`}
        onClose={onClose}
        closeDisabled={submitting}
        closeLabel="Close password recovery modal"
      />

      <form onSubmit={handleSubmit}>
        <ModalBody>
          <div className={fieldStyles.field}>
            <label htmlFor="recovery-new-password">New Password</label>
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
            <label htmlFor="recovery-confirm-password">Confirm Password</label>
            <input
              id="recovery-confirm-password"
              type="password"
              name="confirm_password"
              autoComplete="new-password"
              placeholder="Re-enter password"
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
        </ModalBody>

        <ModalFooter>
          <Button
            type="submit"
            variant="primary"
            disabled={submitting}
            data-testid="password-recovery-submit-btn"
          >
            {submitting && <Spinner size={14} />}
            <span>{submitting ? 'Saving...' : 'Update Password'}</span>
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
};
