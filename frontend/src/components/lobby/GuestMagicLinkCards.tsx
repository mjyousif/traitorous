import { KeyRound, Mail } from 'lucide-react';
import type React from 'react';
import { completeLocalMagicLinkByIdentifier } from '../../lib/accountEmail';
import { isSupabaseConfigured } from '../../lib/supabase';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';
import { AuthStepHeader } from './AuthStepHeader';
import styles from './GuestLanding.module.css';

interface ChooseAuthMethodCardProps {
  identifier: string;
  submitting: boolean;
  sendingLink: boolean;
  error: string | null;
  onBack: () => void;
  onSendMagicLink: () => void;
  onChoosePassword: () => void;
}

export const ChooseAuthMethodCard: React.FC<ChooseAuthMethodCardProps> = ({
  identifier,
  submitting,
  sendingLink,
  error,
  onBack,
  onSendMagicLink,
  onChoosePassword,
}) => {
  const clean = identifier.trim();
  const isEmail = clean.includes('@');

  return (
    <div className={styles.magicSentCard} data-testid="landing-choose-method">
      <AuthStepHeader
        title="Sign in or create an account"
        disabled={submitting}
        backLabel="Use another email or username"
        backTestId="landing-choose-back-btn"
        onBack={onBack}
      />
      <p className={styles.magicSentCopy}>
        Continuing as <strong>{clean}</strong>
      </p>
      {isEmail && (
        <p className={styles.magicSentSubcopy}>
          New here? The magic link will create your account.
        </p>
      )}
      {error && (
        <div className={fieldStyles.errorAlert} role="alert">
          {error}
        </div>
      )}
      <div className={styles.magicSentActions}>
        <Button
          type="button"
          variant="primary"
          fullWidth
          disabled={submitting}
          className={styles.pillBtn}
          onClick={onSendMagicLink}
          data-testid="landing-send-magic-link-btn"
        >
          {sendingLink ? (
            <>
              <Spinner size={16} />
              <span>Sending link…</span>
            </>
          ) : (
            <>
              <Mail size={16} />
              <span>Email me a magic link</span>
            </>
          )}
        </Button>
        <Button
          type="button"
          variant="secondary"
          fullWidth
          disabled={submitting}
          className={styles.pillBtn}
          onClick={onChoosePassword}
          data-testid="landing-password-mode-btn"
        >
          <KeyRound size={16} />
          <span>Continue with password</span>
        </Button>
      </div>
    </div>
  );
};

interface MagicLinkSentCardProps {
  sentEmail: string;
  onBack: () => void;
  onLocalMagicError: (error: string) => void;
  onChoosePassword: () => void;
}

export const MagicLinkSentCard: React.FC<MagicLinkSentCardProps> = ({
  sentEmail,
  onBack,
  onLocalMagicError,
  onChoosePassword,
}) => (
  <div className={styles.magicSentCard} role="status">
    <AuthStepHeader
      title="Check your email"
      backLabel="Use another email"
      backTestId="landing-magic-back-btn"
      onBack={onBack}
    />
    <p className={styles.magicSentCopy}>
      {sentEmail.includes('@') ? (
        <>
          We sent a magic link to <strong>{sentEmail}</strong>.
        </>
      ) : (
        <>
          If an account matches <strong>{sentEmail}</strong>, we sent a magic
          link to its email.
        </>
      )}
    </p>
    <div className={styles.magicSentActions}>
      {!isSupabaseConfigured && (
        <Button
          type="button"
          variant="primary"
          fullWidth
          className={styles.pillBtn}
          onClick={() => {
            const res = completeLocalMagicLinkByIdentifier(sentEmail);
            if (res.error) onLocalMagicError(res.error);
          }}
          data-testid="landing-local-magic-link-btn"
        >
          Open local magic link
        </Button>
      )}
      <Button
        type="button"
        variant="secondary"
        fullWidth
        className={styles.pillBtn}
        onClick={onChoosePassword}
        data-testid="landing-password-mode-btn"
      >
        Continue with password
      </Button>
    </div>
  </div>
);

interface PasswordResetSentCardProps {
  onBack: () => void;
}

export const PasswordResetSentCard: React.FC<PasswordResetSentCardProps> = ({
  onBack,
}) => (
  <div
    className={styles.magicSentCard}
    role="status"
    data-testid="landing-reset-sent"
  >
    <AuthStepHeader
      title="Check your email"
      backLabel="Back to sign in"
      backTestId="landing-reset-header-back-btn"
      onBack={onBack}
    />
    <p className={styles.magicSentCopy}>
      If an account matches that email or username, a password reset link has
      been sent. Check your inbox.
    </p>
    <div className={styles.magicSentActions}>
      <Button
        type="button"
        variant="secondary"
        fullWidth
        className={styles.pillBtn}
        onClick={onBack}
        data-testid="landing-reset-back-btn"
      >
        Back to sign in
      </Button>
    </div>
  </div>
);
