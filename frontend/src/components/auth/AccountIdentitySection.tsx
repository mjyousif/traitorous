import { Camera, User as UserIcon } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { updateAccountEmail } from '../../lib/accountCredentials';
import { loadOwnAvatarUrl } from '../../lib/portraits';
import {
  loadOwnFullName,
  updateAccountDisplayName,
  updateAccountFullName,
} from '../../lib/supabase';
import type { AuthUser } from '../../types/diplomacy';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';
import styles from './AccountSettingsPage.module.css';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'E';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export interface AccountIdentitySectionProps {
  user: AuthUser;
  avatarUrl: string | null;
  onAvatarUrlChange: (url: string | null) => void;
  onOpenPortraitModal: () => void;
  onUpdated: (user: AuthUser, message?: string) => void;
  submitting: boolean;
  onSubmittingChange: (submitting: boolean) => void;
}

/**
 * Identity tab on `/settings`: clickable avatar, optional private Name, public username,
 * and email saved together via a single "Update Profile" button.
 */
export const AccountIdentitySection: React.FC<AccountIdentitySectionProps> = ({
  user,
  avatarUrl,
  onAvatarUrlChange,
  onOpenPortraitModal,
  onUpdated,
  submitting,
  onSubmittingChange,
}) => {
  const [fullName, setFullName] = useState(user.fullName ?? '');
  const [savedFullName, setSavedFullName] = useState(user.fullName ?? '');
  const [nameFocused, setNameFocused] = useState(false);
  const [displayName, setDisplayName] = useState(
    user.needsUsernameSetup ? '' : (user.displayName ?? ''),
  );
  const [usernameFocused, setUsernameFocused] = useState(false);
  const [email, setEmail] = useState(user.email ?? '');
  const [emailFocused, setEmailFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [syncedUser, setSyncedUser] = useState({
    id: user.id,
    displayName: user.displayName ?? '',
    fullName: user.fullName ?? '',
    email: user.email ?? '',
    needsSetup: Boolean(user.needsUsernameSetup),
  });
  if (
    syncedUser.id !== user.id ||
    syncedUser.displayName !== (user.displayName ?? '') ||
    syncedUser.fullName !== (user.fullName ?? '') ||
    syncedUser.email !== (user.email ?? '') ||
    syncedUser.needsSetup !== Boolean(user.needsUsernameSetup)
  ) {
    const nextFullName = user.fullName ?? '';
    setSyncedUser({
      id: user.id,
      displayName: user.displayName ?? '',
      fullName: nextFullName,
      email: user.email ?? '',
      needsSetup: Boolean(user.needsUsernameSetup),
    });
    // Saving one field changes the user too. Only the fields that changed follow it, so one that
    // failed to save keeps what was typed, and its error stays up (#1098).
    const switchedAccount = syncedUser.id !== user.id;
    if (switchedAccount || syncedUser.fullName !== nextFullName) {
      setFullName(nextFullName);
      setSavedFullName(nextFullName);
    }
    if (
      switchedAccount ||
      syncedUser.displayName !== (user.displayName ?? '') ||
      syncedUser.needsSetup !== Boolean(user.needsUsernameSetup)
    ) {
      setDisplayName(user.needsUsernameSetup ? '' : (user.displayName ?? ''));
    }
    if (switchedAccount || syncedUser.email !== (user.email ?? '')) {
      setEmail(user.email ?? '');
    }
    if (switchedAccount) setError(null);
    setNotice(null);
  }

  useEffect(() => {
    let cancelled = false;
    loadOwnAvatarUrl().then((url) => {
      if (!cancelled) onAvatarUrlChange(url);
    });
    loadOwnFullName().then((storedName) => {
      if (!cancelled && storedName !== null) {
        setFullName(storedName);
        setSavedFullName(storedName);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user.id, onAvatarUrlChange]);

  const initialDisplayName = user.needsUsernameSetup
    ? ''
    : (user.displayName ?? '');
  const nameChanged = fullName.trim() !== savedFullName.trim();
  const usernameChanged = displayName.trim() !== initialDisplayName.trim();
  const emailChanged = email.trim() !== (user.email ?? '').trim();
  const hasIdentityChanges = nameChanged || usernameChanged || emailChanged;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasIdentityChanges) return;
    setError(null);
    setNotice(null);
    onSubmittingChange(true);
    try {
      let nextUser = user;
      const errors: string[] = [];
      const notices: string[] = [];

      if (nameChanged) {
        const res = await updateAccountFullName(nextUser, fullName);
        if (res.user) {
          const next = res.fullName ?? '';
          nextUser = res.user;
          setFullName(next);
          setSavedFullName(next);
          notices.push(next ? `Name updated to ${next}.` : 'Name cleared.');
        } else {
          errors.push(res.error || 'Unable to update name.');
        }
      }

      if (usernameChanged) {
        const res = await updateAccountDisplayName(nextUser, displayName);
        if (res.user) {
          nextUser = res.user;
          notices.push(
            res.error ?? `Username updated to ${res.user.displayName}.`,
          );
          if (res.error) errors.push(res.error);
        } else {
          errors.push(res.error || 'Unable to update username.');
        }
      }

      if (emailChanged) {
        const res = await updateAccountEmail(email, nextUser.email);
        if (res.error) {
          errors.push(res.error);
        } else {
          nextUser = res.user ?? nextUser;
          notices.push(
            res.message ??
              'Confirmation links sent to both your current and new email addresses.',
          );
          setEmail(nextUser.email ?? '');
        }
      }

      if (errors.length > 0) setError(errors.join(' '));
      if (notices.length > 0) {
        const message = notices.join(' ');
        setNotice(message);
        onUpdated(nextUser, message);
      }
    } finally {
      onSubmittingChange(false);
    }
  };

  return (
    <section
      id="account-section-profile"
      className={styles.sectionBlock}
      aria-label="Identity"
      data-testid="account-section-profile"
    >
      <h2 className={styles.sectionTitle}>Identity</h2>

      <div className={styles.identityCluster}>
        <Button
          variant="ghost"
          className={styles.avatarButton}
          onClick={onOpenPortraitModal}
          aria-label="Change profile portrait"
          data-testid="settings-avatar-btn"
        >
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
          <span className={styles.avatarOverlay} aria-hidden="true">
            <Camera size={20} />
          </span>
        </Button>
        <div className={styles.identityText}>
          <span className={styles.displayName}>
            {savedFullName || user.displayName}
          </span>
          <span className={styles.identityHandle}>@{user.displayName}</span>
        </div>
      </div>

      <form
        className={styles.fieldStack}
        onSubmit={handleSubmit}
        autoComplete="off"
        data-testid="settings-identity-form"
      >
        <div className={styles.rowForm} data-testid="settings-name-form">
          <label htmlFor="account-name" className={styles.rowLabel}>
            Name
          </label>
          <input
            id="account-name"
            name="full_name"
            type="text"
            className={styles.rowInput}
            autoComplete="name"
            placeholder="Your name (optional)"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            onFocus={() => setNameFocused(true)}
            onBlur={() => setNameFocused(false)}
            maxLength={80}
            disabled={submitting}
          />
          {(nameFocused || nameChanged) && (
            <p className={styles.rowHint}>
              Private to your account. Shown only on your settings page (up to
              80 characters).
            </p>
          )}
        </div>

        <div className={styles.rowForm}>
          <label htmlFor="account-handle" className={styles.rowLabel}>
            Public Username
          </label>
          <input
            id="account-handle"
            name="public_handle"
            type="text"
            className={styles.rowInput}
            autoComplete="off"
            data-lpignore="true"
            data-1p-ignore="true"
            data-bwignore="true"
            data-form-type="other"
            placeholder="e.g. Metternich, IronChancellor"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            onFocus={() => setUsernameFocused(true)}
            onBlur={() => setUsernameFocused(false)}
            minLength={2}
            maxLength={24}
            required
            disabled={submitting}
          />
          {(usernameFocused || usernameChanged) && (
            <p className={styles.rowHint}>
              2–24 characters. Shown in lobbies, room cards, and game standings.
            </p>
          )}
        </div>

        <div
          className={styles.rowForm}
          data-testid="settings-change-email-form"
        >
          <label htmlFor="settings-new-email" className={styles.rowLabel}>
            Email
          </label>
          <input
            id="settings-new-email"
            name="new_email"
            type="email"
            className={styles.rowInput}
            data-testid="account-email"
            autoComplete="email"
            placeholder="new.envoy@chancellery.eu"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onFocus={() => setEmailFocused(true)}
            onBlur={() => setEmailFocused(false)}
            disabled={submitting}
          />
          {(emailFocused || emailChanged) && (
            <p className={styles.rowHint}>
              Supabase sends a confirmation link to both your current email and
              the new address before switching.
            </p>
          )}
        </div>

        {error && (
          <div className={fieldStyles.errorAlert} role="alert">
            {error}
          </div>
        )}
        {notice && (
          <div className={styles.notice} role="status">
            {notice}
          </div>
        )}

        <div className={styles.formActions}>
          <Button
            type="submit"
            variant="primary"
            disabled={submitting || !hasIdentityChanges}
            data-testid="settings-update-profile-btn"
          >
            {submitting ? <Spinner size={15} /> : <UserIcon size={15} />}
            <span>{submitting ? 'Updating...' : 'Update Profile'}</span>
          </Button>
        </div>
      </form>
    </section>
  );
};
