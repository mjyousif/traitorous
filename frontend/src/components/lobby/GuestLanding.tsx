import { LogIn } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { requestPasswordReset } from '../../lib/accountCredentials';
import {
  loginWithIdentifier,
  sendIdentifierMagicLink,
} from '../../lib/accountEmail';
import { passkeysSupported, signInWithPasskey } from '../../lib/passkeys';
import { signInWithOAuthProvider } from '../../lib/supabase';
import type { AuthUser, Power } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { PRIVACY_PATH, TERMS_PATH } from '../../utils/viewMode';
import { useConditionalPasskey } from '../auth/useConditionalPasskey';
import { BrandEmblem } from '../ui/BrandEmblem';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';
import { AuthStepHeader } from './AuthStepHeader';
import { GameBrowser } from './GameBrowser';
import styles from './GuestLanding.module.css';
import {
  ChooseAuthMethodCard,
  MagicLinkSentCard,
  PasswordResetSentCard,
} from './GuestMagicLinkCards';
import { GuestProviderStack } from './GuestProviderStack';
import { GuestUsernameSetup } from './GuestUsernameSetup';

export interface GuestLandingProps {
  pendingUser?: AuthUser | null;
  onSkipUsernameSetup?: () => void;
  loadingGames: boolean;
  onRefreshGames: () => void;
  onOpenAuth: (reason?: string, tab?: 'signin' | 'signup') => void;
  onAuthSuccess?: (user: AuthUser, message?: string) => void;
  onJoinOrEnterGame: (gameId: string, power: Power) => Promise<void>;
  onWatchGame: (gameId: string) => Promise<void>;
}

type AuthStep =
  | 'entry'
  | 'choose'
  | 'sent'
  | 'password'
  | 'reset'
  | 'reset-sent';
type BusyAction = 'passkey' | 'google' | 'discord' | 'submit' | null;

/**
 * Signed-out landing page: left-column passkey / OAuth / magic-link sign-in
 * flow paired with a right-column spectatable games browser.
 */
export const GuestLanding: React.FC<GuestLandingProps> = ({
  pendingUser = null,
  onSkipUsernameSetup,
  loadingGames,
  onRefreshGames,
  onOpenAuth,
  onAuthSuccess,
  onJoinOrEnterGame,
  onWatchGame,
}) => {
  const [step, setStep] = useState<AuthStep>('entry');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [error, setError] = useState<string | null>(null);

  const submitting = busyAction !== null;
  const passkeyBusy = busyAction === 'passkey';

  const abortPasskeyAutofill = useConditionalPasskey(
    passkeysSupported() && !pendingUser && !passkeyBusy,
    {
      onSignedIn: (user) =>
        onAuthSuccess?.(user, `Welcome back, ${user.displayName}!`),
      // Background conditional autofill should fail quietly (e.g. on localhost)
      // instead of showing a red alert before the visitor tries to sign in.
      onError: () => {},
    },
  );

  const handlePasskey = async () => {
    abortPasskeyAutofill();
    setError(null);
    setSentEmail(null);
    setBusyAction('passkey');
    try {
      const res = await signInWithPasskey();
      if (res.user) {
        onAuthSuccess?.(res.user, `Welcome back, ${res.user.displayName}!`);
      } else if (!res.cancelled && res.error) {
        setError(res.error);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleOAuth = async (provider: 'google' | 'discord') => {
    setError(null);
    setSentEmail(null);
    setBusyAction(provider);
    try {
      const res = await signInWithOAuthProvider(provider);
      if (res.error) {
        setError(res.error);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleEmailChange = (value: string) => {
    setEmail(value);
    setError(null);
    setSentEmail(null);
  };

  const handleSendMagicLink = async () => {
    setError(null);
    setBusyAction('submit');
    try {
      const res = await sendIdentifierMagicLink(email);
      if (res.error) {
        setError(res.error);
      } else if (res.sent) {
        const trimmed = email.trim().replace(/\s+/g, ' ');
        setSentEmail(trimmed.includes('@') ? trimmed.toLowerCase() : trimmed);
        setStep('sent');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSentEmail(null);

    if (step === 'entry') {
      const trimmed = email.trim().replace(/\s+/g, ' ');
      if (!trimmed || (trimmed.includes('@') && trimmed.length < 3)) {
        setError('Please enter a valid email address or username.');
        return;
      }
      setStep('choose');
      return;
    }

    if (step === 'reset') {
      setBusyAction('submit');
      try {
        const res = await requestPasswordReset(email);
        if (res.error) {
          setError(res.error);
        } else if (res.sent) {
          setStep('reset-sent');
        }
      } finally {
        setBusyAction(null);
      }
      return;
    }

    if (step !== 'password') return;
    setBusyAction('submit');
    try {
      const res = await loginWithIdentifier(email, password);
      if (res.error) {
        setError(res.error);
      } else if (res.user) {
        onAuthSuccess?.(res.user, `Welcome back, ${res.user.displayName}!`);
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className={styles.guestLanding} data-testid="guest-landing">
      <section
        className={styles.authColumn}
        aria-labelledby="guest-landing-title"
      >
        <div className={styles.brandLockup}>
          <BrandEmblem className={styles.brandEmblem} iconSize={32} />
          <div className={styles.brandCopy}>
            <h1 id="guest-landing-title" className={styles.title}>
              TRAITOROUS
            </h1>
            <p className={styles.tagline}>The Chancellery of Europe</p>
          </div>
        </div>
        <p className={styles.subtitle}>
          Sign in to claim your own nation, save tactical sandbox scenarios, and
          wage multiplayer campaigns across Standard 1901 Europe.
        </p>

        {pendingUser ? (
          <GuestUsernameSetup
            pendingUser={pendingUser}
            onSkip={onSkipUsernameSetup}
            onSuccess={onAuthSuccess}
          />
        ) : (
          <>
            {step === 'entry' && (
              <GuestProviderStack
                busyAction={busyAction}
                submitting={submitting}
                onPasskey={() => void handlePasskey()}
                onOAuth={(provider) => void handleOAuth(provider)}
              />
            )}

            {step !== 'entry' && (
              <div className={styles.stepDivider} aria-hidden="true" />
            )}

            <form
              onSubmit={handleSubmit}
              className={styles.emailForm}
              data-testid="landing-auth-form"
            >
              {step === 'password' && (
                <AuthStepHeader
                  title="Sign in with password"
                  disabled={submitting}
                  headerTestId="landing-password-header"
                  backTestId="landing-back-btn"
                  onBack={() => {
                    setStep('entry');
                    setPassword('');
                    setError(null);
                  }}
                />
              )}

              {step === 'reset' && (
                <AuthStepHeader
                  title="Reset password"
                  disabled={submitting}
                  headerTestId="landing-reset-header"
                  backTestId="landing-reset-step-back-btn"
                  onBack={() => {
                    setStep('password');
                    setPassword('');
                    setError(null);
                  }}
                />
              )}

              {step === 'choose' ? (
                <ChooseAuthMethodCard
                  identifier={email}
                  submitting={submitting}
                  sendingLink={busyAction === 'submit'}
                  error={error}
                  onBack={() => {
                    setStep('entry');
                    setError(null);
                  }}
                  onSendMagicLink={() => void handleSendMagicLink()}
                  onChoosePassword={() => {
                    setError(null);
                    setPassword('');
                    setStep('password');
                  }}
                />
              ) : step === 'sent' && sentEmail ? (
                <MagicLinkSentCard
                  sentEmail={sentEmail}
                  onBack={() => {
                    setSentEmail(null);
                    setStep('entry');
                    setError(null);
                  }}
                  onLocalMagicError={(err) => {
                    setSentEmail(null);
                    setStep('entry');
                    setError(err);
                  }}
                  onChoosePassword={() => {
                    setError(null);
                    setSentEmail(null);
                    setPassword('');
                    setStep('password');
                  }}
                />
              ) : step === 'reset-sent' ? (
                <PasswordResetSentCard
                  onBack={() => {
                    setError(null);
                    setPassword('');
                    setStep('password');
                  }}
                />
              ) : (
                <>
                  <div className={fieldStyles.field}>
                    <input
                      type="text"
                      placeholder="Email or username"
                      aria-label="Email or username"
                      value={email}
                      onChange={(e) => handleEmailChange(e.target.value)}
                      required
                      autoComplete="username webauthn"
                      disabled={submitting}
                      className={styles.input}
                      data-testid="landing-email-input"
                    />
                  </div>

                  {step === 'password' && (
                    <div className={fieldStyles.field}>
                      <input
                        type="password"
                        placeholder="Password"
                        aria-label="Password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={6}
                        autoComplete="current-password"
                        autoFocus={Boolean(email.trim())}
                        disabled={submitting}
                        className={styles.input}
                        data-testid="landing-password-input"
                      />
                      <div className={styles.forgotPasswordRow}>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className={styles.forgotPasswordLink}
                          disabled={submitting}
                          onClick={() => {
                            setError(null);
                            setPassword('');
                            setStep('reset');
                          }}
                          data-testid="landing-forgot-password-btn"
                        >
                          Forgot password?
                        </Button>
                      </div>
                    </div>
                  )}

                  {error && (
                    <div className={fieldStyles.errorAlert} role="alert">
                      {error}
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    fullWidth
                    disabled={
                      submitting ||
                      !email.trim() ||
                      (step === 'password' && !password)
                    }
                    className={cx(styles.pillBtn, styles.continueBtn)}
                    data-testid="landing-submit-btn"
                  >
                    {busyAction === 'submit' ? (
                      <>
                        <Spinner size={16} />
                        <span>
                          {step === 'password'
                            ? 'Signing in…'
                            : 'Sending link…'}
                        </span>
                      </>
                    ) : step === 'password' ? (
                      <>
                        <LogIn size={16} />
                        <span>Sign in</span>
                      </>
                    ) : step === 'reset' ? (
                      'Send reset link'
                    ) : (
                      'Continue'
                    )}
                  </Button>
                </>
              )}
            </form>

            {step === 'entry' && (
              <p className={styles.legalText}>
                By continuing, you agree to our <a href={TERMS_PATH}>Terms</a>{' '}
                and <a href={PRIVACY_PATH}>Privacy Policy</a>.
              </p>
            )}
          </>
        )}
      </section>

      <section
        className={styles.gamesColumn}
        aria-label="Spectate multiplayer games"
        data-testid="landing-games-column"
      >
        <GameBrowser
          user={null}
          myGames={[]}
          refreshSignal={null}
          loadingGames={loadingGames}
          onRefreshGames={onRefreshGames}
          onOpenAuth={onOpenAuth}
          onJoinOrEnterGame={onJoinOrEnterGame}
          onWatchGame={onWatchGame}
          spectateOnly
        />
      </section>
    </div>
  );
};
