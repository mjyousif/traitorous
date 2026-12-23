import { Lock, User as UserIcon } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { updateAccountDisplayName } from '../../lib/supabase';
import type { AuthUser } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { isGeneratedName } from '../../utils/generatedName';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';
import { AuthStepHeader } from './AuthStepHeader';
import styles from './GuestLanding.module.css';

export interface GuestUsernameSetupProps {
  pendingUser: AuthUser;
  onSkip?: () => void;
  onSuccess?: (user: AuthUser, message?: string) => void;
}

/**
 * Inline onboarding form shown on the landing page after OAuth sign-in when the
 * user has not yet chosen a public username (`needsUsernameSetup`).
 */
export const GuestUsernameSetup: React.FC<GuestUsernameSetupProps> = ({
  pendingUser,
  onSkip,
  onSuccess,
}) => {
  const [typedUsername, setTypedUsername] = useState<string | null>(null);
  // The generated name is offered, so a player can keep it by just continuing.
  const publicUsername =
    typedUsername ??
    (isGeneratedName(pendingUser.displayName) ? pendingUser.displayName : '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await updateAccountDisplayName(pendingUser, publicUsername);
      if (res.user && !res.error) {
        onSuccess?.(res.user, `Username updated to ${res.user.displayName}.`);
      } else {
        setError(res.error || 'Unable to update username.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className={styles.stepDivider} aria-hidden="true" />
      <div
        className={styles.usernameSetupCard}
        data-testid="landing-username-setup"
      >
        <AuthStepHeader
          title="Choose your public username"
          asHeading
          disabled={submitting}
          backTestId="landing-skip-username-btn"
          onBack={onSkip}
        />

        <form
          onSubmit={handleSubmit}
          className={styles.emailForm}
          autoComplete="off"
          data-testid="landing-username-form"
        >
          <div className={fieldStyles.field}>
            <span className={styles.fieldLabel}>Email</span>
            <div
              className={styles.readonlyEmail}
              data-testid="landing-pending-email"
            >
              <Lock size={14} />
              <span>{pendingUser.email ?? 'No email on file'}</span>
            </div>
          </div>

          <div className={fieldStyles.field}>
            <label htmlFor="landing-public-username">Username</label>
            <input
              id="landing-public-username"
              type="text"
              value={publicUsername}
              onChange={(e) => setTypedUsername(e.target.value)}
              required
              minLength={2}
              maxLength={24}
              autoFocus
              disabled={submitting}
              className={styles.input}
              data-testid="landing-public-username-input"
            />
            <span className={styles.fieldHint}>
              2–24 characters. Cannot contain &quot;@&quot;.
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
            fullWidth
            disabled={submitting || publicUsername.trim().length < 2}
            className={cx(styles.pillBtn, styles.submitBtn)}
            data-testid="landing-set-username-btn"
          >
            {submitting ? (
              <>
                <Spinner size={16} />
                <span>Creating account…</span>
              </>
            ) : (
              <>
                <UserIcon size={16} />
                <span>Create account</span>
              </>
            )}
          </Button>
        </form>
      </div>
    </>
  );
};
