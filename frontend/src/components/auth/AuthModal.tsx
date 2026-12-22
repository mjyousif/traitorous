import {
  Fingerprint,
  KeyRound,
  LogIn,
  Mail,
  ShieldCheck,
  Sparkles,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { passkeysSupported, signInWithPasskey } from '../../lib/passkeys';
import {
  isSupabaseConfigured,
  sendMagicLink,
  signInWithEmailPassword,
  signInWithOAuthProvider,
  signUpWithEmailPassword,
} from '../../lib/supabase';
import type { AuthUser } from '../../types/diplomacy';
import { PRIVACY_PATH, TERMS_PATH } from '../../utils/viewMode';
import { Modal, ModalCloseButton } from '../modal/Modal';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Spinner } from '../ui/Spinner';
import styles from './AuthModal.module.css';
import { ForgotPasswordForm } from './ForgotPasswordForm';
import { useConditionalPasskey } from './useConditionalPasskey';

export interface AuthFormProps {
  isOpen: boolean;
  onClose?: () => void;
  onSuccess: (user: AuthUser, message?: string) => void;
  initialTab?: 'signin' | 'signup' | 'magic';
  reasonBanner?: string | null;
  headingId?: string;
}

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (user: AuthUser, message?: string) => void;
  initialTab?: 'signin' | 'signup' | 'magic';
  reasonBanner?: string | null;
}

export const AuthForm: React.FC<AuthFormProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialTab = 'signin',
  reasonBanner,
  headingId = 'auth-modal-title',
}) => {
  const [tab, setTab] = useState<'signin' | 'signup' | 'magic'>(initialTab);
  const [forgotMode, setForgotMode] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busyAction, setBusyAction] = useState<
    'passkey' | 'google' | 'discord' | 'submit' | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const submitting = busyAction !== null;
  const passkeyBusy = busyAction === 'passkey';
  const showPasskeys = passkeysSupported();

  const finishPasskeySignIn = (user: AuthUser) => {
    onSuccess(user, `Welcome back, ${user.displayName}!`);
    onClose?.();
  };

  // Offer saved passkeys in the email field's autofill while signing in. Paused during the
  // passkey button's own prompt, since the browser runs one WebAuthn request at a time.
  const abortPasskeyAutofill = useConditionalPasskey(
    showPasskeys && isOpen && !forgotMode && tab !== 'signup' && !passkeyBusy,
    { onSignedIn: finishPasskeySignIn, onError: setError },
  );

  // The modal stays mounted while closed, so `useState(initialTab)` alone
  // would keep the first tab forever. Reset during render (not in an
  // effect) so the right tab shows on the first paint: every opening starts
  // clean on `initialTab`, and a new `initialTab` while open switches tabs
  // the way the tab buttons do.
  const [shownWith, setShownWith] = useState({ isOpen, initialTab });
  if (shownWith.isOpen !== isOpen || shownWith.initialTab !== initialTab) {
    const reopened = isOpen && !shownWith.isOpen;
    setShownWith({ isOpen, initialTab });
    if (isOpen) {
      setTab(initialTab);
      setForgotMode(false);
      setError(null);
      setInfoMessage(null);
    }
    if (reopened) {
      setEmail('');
      setPassword('');
      setDisplayName('');
    }
  }

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setBusyAction('submit');

    try {
      if (tab === 'signin') {
        const res = await signInWithEmailPassword(email, password);
        if (res.error) {
          setError(res.error);
        } else if (res.user) {
          onSuccess(res.user, `Welcome back, ${res.user.displayName}!`);
          onClose?.();
        }
      } else if (tab === 'signup') {
        const res = await signUpWithEmailPassword(email, password, displayName);
        if (res.error) {
          setError(res.error);
        } else if (res.user) {
          if (res.message) {
            setInfoMessage(res.message);
          } else {
            onSuccess(
              res.user,
              `Account created! Welcome to the Diplomatic Corps, ${res.user.displayName}.`,
            );
            onClose?.();
          }
        }
      } else if (tab === 'magic') {
        const res = await sendMagicLink(email);
        if (res.error) {
          setError(res.error);
        } else if (res.sent) {
          if (isSupabaseConfigured) {
            setInfoMessage(
              `Magic sign-in link sent to ${email}. Check your inbox!`,
            );
          } else {
            onClose?.();
          }
        }
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handlePasskey = async () => {
    abortPasskeyAutofill();
    setError(null);
    setInfoMessage(null);
    setBusyAction('passkey');
    try {
      const res = await signInWithPasskey();
      if (res.user) {
        finishPasskeySignIn(res.user);
      } else if (!res.cancelled && res.error) {
        setError(res.error);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleOAuth = async (provider: 'google' | 'discord') => {
    setError(null);
    setBusyAction(provider);
    try {
      const res = await signInWithOAuthProvider(provider);
      if (res.error) {
        setError(res.error);
      } else if (!isSupabaseConfigured) {
        onClose?.();
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <>
      <div className={styles.authModalHeader}>
        <div className={styles.authModalTitleRow}>
          <ShieldCheck size={20} className={styles.authShieldIcon} />
          <h2 id={headingId}>Diplomatic Credentials</h2>
        </div>
        {onClose && (
          <ModalCloseButton
            onClick={onClose}
            aria-label="Close authentication modal"
          >
            <X size={18} />
          </ModalCloseButton>
        )}
      </div>

      {reasonBanner && (
        <div className={styles.authReasonBanner}>{reasonBanner}</div>
      )}

      {!isSupabaseConfigured && (
        <div className={styles.authProviderStatus}>
          <span className={styles.statusPill} data-source="local">
            <Zap size={12} /> Local Dev Auth Mode (Add VITE_SUPABASE_URL in .env
            for cloud)
          </span>
        </div>
      )}

      {forgotMode ? (
        <ForgotPasswordForm
          initialIdentifier={email}
          onBack={() => {
            setForgotMode(false);
            setError(null);
            setInfoMessage(null);
          }}
          onBusyChange={(busy) => setBusyAction(busy ? 'submit' : null)}
        />
      ) : (
        <>
          {showPasskeys && (
            <Button
              variant="secondary"
              fullWidth
              className={styles.passkeyBtn}
              onClick={handlePasskey}
              disabled={submitting}
              data-testid="auth-passkey-signin"
            >
              {busyAction === 'passkey' ? (
                <Spinner size={15} className={styles.oauthIcon} />
              ) : (
                <Fingerprint size={15} className={styles.oauthIcon} />
              )}
              {busyAction === 'passkey'
                ? 'Waiting for passkey…'
                : 'Sign in with a passkey'}
            </Button>
          )}

          {/* One-Click OAuth Providers */}
          <div className={styles.authOauthGrid}>
            <Button
              variant="secondary"
              className={styles.oauthBtn}
              onClick={() => handleOAuth('google')}
              disabled={submitting}
            >
              {busyAction === 'google' ? (
                <Spinner size={14} className={styles.oauthIcon} />
              ) : (
                <span className={styles.oauthIcon}>G</span>
              )}
              {busyAction === 'google' ? 'Connecting…' : 'Continue with Google'}
            </Button>
            <Button
              variant="secondary"
              className={styles.oauthBtn}
              onClick={() => handleOAuth('discord')}
              disabled={submitting}
            >
              {busyAction === 'discord' ? (
                <Spinner size={14} className={styles.oauthIcon} />
              ) : (
                <span className={styles.oauthIcon}>◈</span>
              )}
              {busyAction === 'discord'
                ? 'Connecting…'
                : 'Continue with Discord'}
            </Button>
          </div>

          <div className={styles.authDivider}>
            <span>or use email credentials</span>
          </div>

          {/* Mode Switcher Tabs */}
          <SegmentedControl<'signin' | 'signup' | 'magic'>
            value={tab}
            onChange={(nextTab) => {
              setTab(nextTab);
              setError(null);
              setInfoMessage(null);
            }}
            ariaLabel="Authentication method"
            semantics="tabs"
            tone="gold"
            size="md"
            fullWidth
            className={styles.authTabs}
            options={[
              {
                value: 'signin',
                label: 'Sign In',
                icon: <LogIn size={14} />,
                testId: 'auth-tab-signin',
              },
              {
                value: 'signup',
                label: 'Create Account',
                icon: <UserPlus size={14} />,
                testId: 'auth-tab-signup',
              },
              {
                value: 'magic',
                label: 'Magic Link',
                icon: <Sparkles size={14} />,
                testId: 'auth-tab-magic',
              },
            ]}
          />

          <form onSubmit={handleSubmit} className={styles.authForm}>
            {tab === 'signup' && (
              <div className={fieldStyles.field}>
                <label htmlFor="auth-display-name">Public Username</label>
                <input
                  id="auth-display-name"
                  type="text"
                  name="public_username"
                  autoComplete="nickname"
                  placeholder="e.g. Talleyrand (2–24 chars, no email)"
                  required
                  minLength={2}
                  maxLength={24}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
            )}

            <div className={fieldStyles.field}>
              <label htmlFor="auth-email">
                <Mail size={13} /> Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                name="email"
                autoComplete="username webauthn"
                placeholder="envoy@chancellery.eu"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            {tab !== 'magic' && (
              <div className={fieldStyles.field}>
                <label htmlFor="auth-password">
                  <KeyRound size={13} /> Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  name="password"
                  autoComplete={
                    tab === 'signup' ? 'new-password' : 'current-password'
                  }
                  placeholder="Minimum 6 characters"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                {tab === 'signin' && (
                  <div className={styles.forgotPasswordRow}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className={styles.forgotPasswordLink}
                      onClick={() => {
                        setError(null);
                        setInfoMessage(null);
                        setForgotMode(true);
                      }}
                      disabled={submitting}
                      data-testid="auth-forgot-password-btn"
                    >
                      Forgot password?
                    </Button>
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className={fieldStyles.errorAlert} role="alert">
                {error}
              </div>
            )}
            {infoMessage && (
              <div className={styles.authInfoBox}>{infoMessage}</div>
            )}

            <Button
              type="submit"
              variant="primary"
              className={styles.authSubmitBtn}
              disabled={submitting}
            >
              {busyAction === 'submit' && <Spinner size={15} />}
              {busyAction === 'submit'
                ? 'Authenticating...'
                : tab === 'signin'
                  ? 'Sign In to Chancellery'
                  : tab === 'signup'
                    ? 'Create Diplomatic Account'
                    : 'Send Passwordless Magic Link'}
            </Button>
          </form>
        </>
      )}

      {onClose && (
        <div className={styles.authFooterNote}>
          <span>Just want to experiment with moves?</span>
          <button
            type="button"
            className={styles.authGuestLink}
            onClick={onClose}
          >
            Continue in Guest Sandbox Mode →
          </button>
        </div>
      )}

      <p className={styles.authPrivacyNote}>
        By signing in you agree to our{' '}
        <a
          href={TERMS_PATH}
          target="_blank"
          rel="noopener"
          data-testid="auth-terms-link"
        >
          Terms of Service
        </a>
        . How we handle your account and game data is set out in our{' '}
        <a
          href={PRIVACY_PATH}
          target="_blank"
          rel="noopener"
          data-testid="auth-privacy-link"
        >
          Privacy Policy
        </a>
        .
      </p>
    </>
  );
};

export const AuthModal: React.FC<AuthModalProps> = (props) => {
  if (!props.isOpen) return null;
  return (
    <Modal
      onBackdropClick={props.onClose}
      onEscape={props.onClose}
      cardClassName={styles.authModalCard}
      cardProps={{
        role: 'dialog',
        'aria-modal': true,
        'aria-labelledby': 'auth-modal-title',
      }}
    >
      <AuthForm {...props} />
    </Modal>
  );
};
