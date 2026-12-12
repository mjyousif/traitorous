import {
  ArrowLeft,
  LogIn,
  LogOut,
  ShieldCheck,
  UserCircle,
  User as UserIcon,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { portraitIdFromUrl } from '../../data/leaderPortraits';
import { passkeysSupported } from '../../lib/passkeys';
import { loadOwnAvatarUrl } from '../../lib/portraits';
import { updateAccountDisplayName } from '../../lib/supabase';
import type { AuthUser } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { Spinner } from '../ui/Spinner';
import styles from './AccountSettingsPage.module.css';
import { DeleteAccountSection } from './DeleteAccountSection';
import { DownloadDataSection } from './DownloadDataSection';
import { EmailNotificationsSection } from './EmailNotificationsSection';
import { PasskeysSection } from './PasskeysSection';
import { PortraitPicker } from './PortraitPicker';
import { SignInCredentialsSection } from './SignInCredentialsSection';

export interface AccountSettingsPageProps {
  user: AuthUser | null;
  onBackToLobby: () => void;
  onOpenProfile: () => void;
  onOpenAuth: (reason?: string) => void;
  onUpdated: (user: AuthUser, message?: string) => void;
  onSignOut: () => void;
  /** Called after the account was deleted and its session dropped. */
  onAccountDeleted: () => void;
}

const SECTIONS = [
  { id: 'profile', label: 'Profile' },
  { id: 'security', label: 'Security' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'account', label: 'Account' },
] as const;

function jumpTo(id: string) {
  document
    .getElementById(`account-section-${id}`)
    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'E';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const AccountSettingsPage: React.FC<AccountSettingsPageProps> = ({
  user,
  onBackToLobby,
  onOpenProfile,
  onOpenAuth,
  onUpdated,
  onSignOut,
  onAccountDeleted,
}) => {
  const [displayName, setDisplayName] = useState(
    user?.needsUsernameSetup ? '' : (user?.displayName ?? ''),
  );
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [syncedUser, setSyncedUser] = useState({
    id: user?.id ?? null,
    displayName: user?.displayName ?? '',
    needsSetup: Boolean(user?.needsUsernameSetup),
  });
  if (
    syncedUser.id !== (user?.id ?? null) ||
    syncedUser.displayName !== (user?.displayName ?? '') ||
    syncedUser.needsSetup !== Boolean(user?.needsUsernameSetup)
  ) {
    setSyncedUser({
      id: user?.id ?? null,
      displayName: user?.displayName ?? '',
      needsSetup: Boolean(user?.needsUsernameSetup),
    });
    setDisplayName(user?.needsUsernameSetup ? '' : (user?.displayName ?? ''));
    setError(null);
    setSubmitting(false);
  }

  useEffect(() => {
    if (!user) {
      setAvatarUrl(null);
      return;
    }
    let cancelled = false;
    loadOwnAvatarUrl().then((url) => {
      if (!cancelled) setAvatarUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await updateAccountDisplayName(user, displayName);
      if (res.user) {
        onUpdated(
          res.user,
          res.error ?? `Username updated to ${res.user.displayName}.`,
        );
        if (res.error) setError(res.error);
      } else {
        setError(res.error || 'Unable to update username.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main
      className={cx(styles.settingsPage, scrollbarStyles.thin)}
      data-testid="account-settings-page"
    >
      <div className={styles.settingsInner}>
        <div className={styles.topNavRow}>
          <Button
            variant="ghost"
            size="sm"
            onClick={onBackToLobby}
            data-testid="settings-back-lobby-btn"
          >
            <ArrowLeft size={14} />
            <span>Back to Lobby</span>
          </Button>
          {user && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onOpenProfile}
              data-testid="settings-view-profile-btn"
            >
              <UserCircle size={14} />
              <span>View My Profile</span>
            </Button>
          )}
        </div>

        {!user ? (
          <div
            className={styles.stateCard}
            data-testid="settings-auth-required"
          >
            <LogIn size={24} className={styles.goldAccent} />
            <h2>Sign In to Manage Your Account</h2>
            <p>
              Sign in to set your public username, choose a WWI leader profile
              portrait, and manage passkeys.
            </p>
            <Button
              variant="primary"
              onClick={() =>
                onOpenAuth('Sign in to manage your account settings.')
              }
            >
              <LogIn size={15} />
              <span>Sign In / Register</span>
            </Button>
          </div>
        ) : (
          <>
            <header className={styles.headerCard}>
              <div className={styles.identityCluster}>
                <div className={styles.avatarLarge} aria-hidden="true">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt=""
                      className={styles.avatarLargeImg}
                      data-testid="settings-avatar-img"
                    />
                  ) : (
                    <span>{getInitials(user.displayName)}</span>
                  )}
                </div>
                <div className={styles.identityText}>
                  <div className={styles.titleRow}>
                    <ShieldCheck size={18} className={styles.goldAccent} />
                    <h1>Account Settings</h1>
                  </div>
                  <div className={styles.handleRow}>
                    <span className={styles.displayName}>
                      {user.displayName}
                    </span>
                  </div>
                </div>
              </div>
            </header>

            <nav
              className={styles.sectionNav}
              aria-label="Account sections"
              data-testid="account-section-nav"
            >
              {SECTIONS.map((sec) => (
                <Button
                  key={sec.id}
                  variant="secondary"
                  size="sm"
                  onClick={() => jumpTo(sec.id)}
                  data-testid={`account-nav-${sec.id}`}
                >
                  {sec.label}
                </Button>
              ))}
            </nav>

            <section
              id="account-section-profile"
              className={styles.group}
              aria-label="Profile"
              data-testid="account-section-profile"
            >
              <section className={styles.sectionCard} aria-label="Identity">
                <h2 className={styles.sectionTitle}>Identity</h2>
                <form
                  className={styles.form}
                  onSubmit={handleSubmit}
                  autoComplete="off"
                >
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
                    />
                    <span>
                      2–24 characters. Shown in lobbies, room cards, and game
                      standings.
                    </span>
                  </div>

                  {error && (
                    <div className={fieldStyles.errorAlert} role="alert">
                      {error}
                    </div>
                  )}

                  <div className={styles.formActions}>
                    <Button
                      type="submit"
                      variant="primary"
                      disabled={submitting}
                    >
                      {submitting ? (
                        <Spinner size={15} />
                      ) : (
                        <UserIcon size={15} />
                      )}
                      <span>{submitting ? 'Saving...' : 'Save Username'}</span>
                    </Button>
                  </div>
                </form>
              </section>

              <div className={styles.sectionCard}>
                <PortraitPicker
                  collapsible
                  selectedId={portraitIdFromUrl(avatarUrl)}
                  onChanged={(msg, nextUrl) => {
                    setAvatarUrl(nextUrl);
                    onUpdated(user, msg);
                  }}
                />
              </div>
            </section>

            <section
              id="account-section-security"
              className={styles.group}
              aria-label="Security"
              data-testid="account-section-security"
            >
              <div className={styles.sectionCard}>
                <SignInCredentialsSection user={user} onUpdated={onUpdated} />
              </div>

              {passkeysSupported() && (
                <div className={styles.sectionCard}>
                  <PasskeysSection />
                </div>
              )}
            </section>

            <section
              id="account-section-notifications"
              className={styles.group}
              aria-label="Notifications"
              data-testid="account-section-notifications"
            >
              <EmailNotificationsSection userId={user.id} />
            </section>

            <section
              id="account-section-account"
              className={styles.group}
              aria-label="Account"
              data-testid="account-section-account"
            >
              <section className={styles.sectionCard} aria-label="Session">
                <div className={styles.sessionRow}>
                  <div>
                    <h2 className={styles.sectionTitle}>Session</h2>
                    <p className={styles.sessionHint}>
                      Signing out returns you to Guest Mode on this browser.
                    </p>
                  </div>
                  <Button
                    variant="danger-soft"
                    onClick={onSignOut}
                    disabled={submitting}
                  >
                    <LogOut size={14} />
                    <span>Sign Out</span>
                  </Button>
                </div>
              </section>

              <DownloadDataSection />

              <DeleteAccountSection
                userId={user.id}
                onDeleted={onAccountDeleted}
              />
            </section>
          </>
        )}
      </div>
    </main>
  );
};
