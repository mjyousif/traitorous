import { Lock, LogIn, LogOut, User as UserIcon } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { portraitIdFromUrl } from '../../data/leaderPortraits';
import { passkeysSupported } from '../../lib/passkeys';
import { loadOwnAvatarUrl } from '../../lib/portraits';
import { updateAccountDisplayName } from '../../lib/supabase';
import type { AuthUser } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { LobbyPageShell } from '../lobby/LobbyPageShell';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { Spinner } from '../ui/Spinner';
import styles from './AccountSettingsPage.module.css';
import { DeleteAccountSection } from './DeleteAccountSection';
import { PasskeysSection } from './PasskeysSection';
import { PortraitPicker } from './PortraitPicker';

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

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'E';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const AccountSettingsPage: React.FC<AccountSettingsPageProps> = ({
  user,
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
      <LobbyPageShell
        title="Settings"
        subtitle={
          user
            ? `Manage your Envoy identity, portrait, and passkeys for @${user.displayName}.`
            : 'Sign in to manage your Envoy identity, portrait, and passkeys.'
        }
      >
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
            <section className={styles.sectionCard} aria-label="Identity">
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
                <h2 className={styles.sectionTitle}>Identity</h2>
              </div>
              <form
                className={styles.form}
                onSubmit={handleSubmit}
                autoComplete="off"
              >
                <div className={fieldStyles.field}>
                  <span className={styles.fieldLabel}>
                    Signed-in Email (Private)
                  </span>
                  <div
                    className={styles.readonlyValue}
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
                  <Button type="submit" variant="primary" disabled={submitting}>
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
                selectedId={portraitIdFromUrl(avatarUrl)}
                onChanged={(msg, nextUrl) => {
                  setAvatarUrl(nextUrl);
                  onUpdated(user, msg);
                }}
              />
            </div>

            {passkeysSupported() && (
              <div className={styles.sectionCard}>
                <PasskeysSection />
              </div>
            )}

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

            <DeleteAccountSection
              userId={user.id}
              onDeleted={onAccountDeleted}
            />
          </>
        )}
      </LobbyPageShell>
    </main>
  );
};
