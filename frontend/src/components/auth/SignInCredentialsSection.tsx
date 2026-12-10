import { KeyRound, Mail } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import {
  hasPasswordIdentity,
  MIN_PASSWORD_LEN,
  updateAccountEmail,
  updateAccountPassword,
} from '../../lib/accountCredentials';
import type { AuthUser } from '../../types/diplomacy';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';
import styles from './SignInCredentialsSection.module.css';

export interface SignInCredentialsSectionProps {
  user: AuthUser;
  onUpdated: (user: AuthUser, message?: string) => void;
}

export const SignInCredentialsSection: React.FC<
  SignInCredentialsSectionProps
> = ({ user, onUpdated }) => {
  const hasEmailPassword = hasPasswordIdentity(user);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);

  const [newEmail, setNewEmail] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailNotice, setEmailNotice] = useState<string | null>(null);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordNotice(null);
    setPasswordBusy(true);
    try {
      const res = await updateAccountPassword(newPassword, confirmPassword);
      if (res.error) {
        setPasswordError(res.error);
        return;
      }
      setNewPassword('');
      setConfirmPassword('');
      const msg = hasEmailPassword ? 'Password updated.' : 'Password set.';
      setPasswordNotice(msg);
      onUpdated(user, msg);
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    setEmailNotice(null);
    setEmailBusy(true);
    try {
      const res = await updateAccountEmail(newEmail, user.email);
      if (res.error) {
        setEmailError(res.error);
        return;
      }
      setNewEmail('');
      const msg =
        res.message ??
        'Confirmation links sent to both your current and new email addresses.';
      setEmailNotice(msg);
      onUpdated(res.user ?? user, msg);
    } finally {
      setEmailBusy(false);
    }
  };

  return (
    <section
      className={styles.credentialsSection}
      aria-label="Sign-in"
      data-testid="account-signin-section"
    >
      <h2 className={styles.sectionTitle}>Sign-in</h2>

      <form
        className={styles.subBlock}
        onSubmit={handlePasswordSubmit}
        autoComplete="off"
        data-testid="settings-change-password-form"
      >
        <h3 className={styles.subTitle}>
          <KeyRound size={14} />{' '}
          {hasEmailPassword ? 'Change Password' : 'Set Password'}
        </h3>
        <p className={styles.hint}>
          {hasEmailPassword
            ? 'Set a new password (or add one if you signed in with a magic link).'
            : 'Add a password to also sign in with email and password.'}
        </p>

        <div className={fieldStyles.field}>
          <label htmlFor="settings-new-password">New Password</label>
          <input
            id="settings-new-password"
            name="new_password"
            type="password"
            autoComplete="new-password"
            placeholder={`Minimum ${MIN_PASSWORD_LEN} characters`}
            required
            minLength={MIN_PASSWORD_LEN}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            disabled={passwordBusy}
          />
        </div>

        <div className={fieldStyles.field}>
          <label htmlFor="settings-confirm-password">
            Confirm New Password
          </label>
          <input
            id="settings-confirm-password"
            name="confirm_password"
            type="password"
            autoComplete="new-password"
            placeholder="Re-enter your new password"
            required
            minLength={MIN_PASSWORD_LEN}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={passwordBusy}
          />
        </div>

        {passwordError && (
          <div className={fieldStyles.errorAlert} role="alert">
            {passwordError}
          </div>
        )}
        {passwordNotice && (
          <div className={styles.notice} role="status">
            {passwordNotice}
          </div>
        )}

        <div className={styles.formActions}>
          <Button
            type="submit"
            variant="secondary"
            disabled={passwordBusy}
            data-testid="settings-update-password-btn"
          >
            {passwordBusy ? <Spinner size={15} /> : <KeyRound size={15} />}
            <span>
              {passwordBusy
                ? hasEmailPassword
                  ? 'Updating...'
                  : 'Saving...'
                : hasEmailPassword
                  ? 'Update Password'
                  : 'Set Password'}
            </span>
          </Button>
        </div>
      </form>

      <form
        className={styles.subBlock}
        onSubmit={handleEmailSubmit}
        autoComplete="off"
        data-testid="settings-change-email-form"
      >
        <h3 className={styles.subTitle}>
          <Mail size={14} /> Change Email
        </h3>
        <p className={styles.hint}>
          Current email (private):{' '}
          <strong data-testid="account-email">
            {user.email ?? 'none on file'}
          </strong>
        </p>
        <p className={styles.hint}>
          Supabase sends a confirmation link to both your current email and the
          new address before switching.
        </p>

        <div className={fieldStyles.field}>
          <label htmlFor="settings-new-email">New Email Address</label>
          <input
            id="settings-new-email"
            name="new_email"
            type="email"
            autoComplete="email"
            placeholder="new.envoy@chancellery.eu"
            required
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            disabled={emailBusy}
          />
        </div>

        {emailError && (
          <div className={fieldStyles.errorAlert} role="alert">
            {emailError}
          </div>
        )}
        {emailNotice && (
          <div className={styles.notice} role="status">
            {emailNotice}
          </div>
        )}

        <div className={styles.formActions}>
          <Button
            type="submit"
            variant="secondary"
            disabled={emailBusy}
            data-testid="settings-change-email-btn"
          >
            {emailBusy ? <Spinner size={15} /> : <Mail size={15} />}
            <span>{emailBusy ? 'Sending...' : 'Change Email'}</span>
          </Button>
        </div>
      </form>
    </section>
  );
};
