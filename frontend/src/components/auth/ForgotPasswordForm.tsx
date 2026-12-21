import { ArrowLeft, Mail } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { requestPasswordReset } from '../../lib/accountCredentials';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';
import styles from './AuthModal.module.css';

interface ForgotPasswordFormProps {
  initialIdentifier?: string;
  onBack: () => void;
  onBusyChange?: (busy: boolean) => void;
}

export const RESET_CONFIRMATION_MESSAGE =
  'If an account matches that email or username, a password reset link has been sent. Check your inbox.';

export const ForgotPasswordForm: React.FC<ForgotPasswordFormProps> = ({
  initialIdentifier = '',
  onBack,
  onBusyChange,
}) => {
  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSentMessage(null);
    setSubmitting(true);
    onBusyChange?.(true);
    try {
      const res = await requestPasswordReset(identifier);
      if (res.error) {
        setError(res.error);
      } else if (res.sent) {
        setSentMessage(RESET_CONFIRMATION_MESSAGE);
      }
    } finally {
      setSubmitting(false);
      onBusyChange?.(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={styles.authForm}
      data-testid="auth-forgot-password-form"
    >
      <p className={styles.forgotHint}>
        Enter your email address or public username and we&rsquo;ll send a link
        to set a new password.
      </p>

      <div className={fieldStyles.field}>
        <label htmlFor="auth-reset-identifier">
          <Mail size={13} /> Email or Username
        </label>
        <input
          id="auth-reset-identifier"
          type="text"
          name="reset_identifier"
          autoComplete="username"
          placeholder="envoy@chancellery.eu or Talleyrand"
          required
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          disabled={submitting}
          data-testid="auth-reset-identifier-input"
        />
      </div>

      {error && (
        <div className={fieldStyles.errorAlert} role="alert">
          {error}
        </div>
      )}
      {sentMessage && (
        <div className={styles.authInfoBox} role="status">
          {sentMessage}
        </div>
      )}

      <Button
        type="submit"
        variant="primary"
        className={styles.authSubmitBtn}
        disabled={submitting}
        data-testid="auth-reset-submit-btn"
      >
        {submitting && <Spinner size={15} />}
        <span>{submitting ? 'Sending...' : 'Send Reset Link'}</span>
      </Button>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onBack}
        disabled={submitting}
        data-testid="auth-reset-back-btn"
      >
        <ArrowLeft size={14} />
        <span>Back to Sign In</span>
      </Button>
    </form>
  );
};
