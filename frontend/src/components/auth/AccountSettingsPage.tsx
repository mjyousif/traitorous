import {
  Bell,
  KeyRound,
  LogIn,
  LogOut,
  ShieldAlert,
  User as UserIcon,
  X,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { portraitIdFromUrl } from '../../data/leaderPortraits';
import { passkeysSupported } from '../../lib/passkeys';
import type { AuthUser } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import type { DisplayPrefs } from '../../utils/displayPrefs';
import { SoundSettingsSection } from '../header/SoundSettingsSection';
import { LobbyPageShell } from '../lobby/LobbyPageShell';
import { Modal, ModalCloseButton } from '../modal/Modal';
import {
  type SettingsCategoryItem,
  SettingsCategorySidebar,
} from '../settings/SettingsCategorySidebar';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { AccountIdentitySection } from './AccountIdentitySection';
import styles from './AccountSettingsPage.module.css';
import { DeleteAccountSection } from './DeleteAccountSection';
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
  /** Browser-local display preferences for match sound notification controls. */
  displayPrefs?: DisplayPrefs;
  onChangeDisplayPrefs?: (change: Partial<DisplayPrefs>) => void;
}

type SettingsCategory = 'identity' | 'password' | 'notifications' | 'account';

const ACCOUNT_CATEGORIES: readonly SettingsCategoryItem<SettingsCategory>[] = [
  { id: 'identity', label: 'Identity', icon: UserIcon },
  { id: 'password', label: 'Authentication', icon: KeyRound },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'account', label: 'Account', icon: ShieldAlert },
];

export const AccountSettingsPage: React.FC<AccountSettingsPageProps> = ({
  user,
  onOpenAuth,
  onUpdated,
  onSignOut,
  onAccountDeleted,
  displayPrefs,
  onChangeDisplayPrefs,
}) => {
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [portraitModalOpen, setPortraitModalOpen] = useState(false);
  const [activeCategory, setActiveCategory] =
    useState<SettingsCategory>('identity');
  const [submitting, setSubmitting] = useState(false);

  return (
    <>
      <main
        className={cx(styles.settingsPage, scrollbarStyles.thin)}
        data-testid="account-settings-page"
      >
        <LobbyPageShell
          title="Account Settings"
          subtitle={
            user
              ? 'Manage your public identity, sign-in credentials, notifications, and session.'
              : 'Manage your public username, leader portrait, passkeys, and notification preferences.'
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
            <div className={styles.twoPane}>
              <SettingsCategorySidebar
                categories={ACCOUNT_CATEGORIES}
                activeCategory={activeCategory}
                onSelect={setActiveCategory}
                ariaLabel="Account settings categories"
                tabIdPrefix="account-tab"
                panelId="account-settings-tabpanel"
                testIdPrefix="account-category"
              />

              <div
                id="account-settings-tabpanel"
                role="tabpanel"
                aria-labelledby={`account-tab-${activeCategory}`}
                className={styles.panePanel}
              >
                {activeCategory === 'identity' && (
                  <AccountIdentitySection
                    user={user}
                    avatarUrl={avatarUrl}
                    onAvatarUrlChange={setAvatarUrl}
                    onOpenPortraitModal={() => setPortraitModalOpen(true)}
                    onUpdated={onUpdated}
                    submitting={submitting}
                    onSubmittingChange={setSubmitting}
                  />
                )}

                {activeCategory === 'password' && (
                  <>
                    <div className={styles.sectionBlock}>
                      <SignInCredentialsSection
                        user={user}
                        onUpdated={onUpdated}
                        part="password"
                      />
                    </div>

                    {(passkeysSupported() || import.meta.env.DEV) && (
                      <section
                        id="account-section-security"
                        className={styles.sectionBlock}
                        aria-label="Passkeys"
                        data-testid="account-section-security"
                      >
                        <PasskeysSection />
                      </section>
                    )}
                  </>
                )}

                {activeCategory === 'notifications' && (
                  <div
                    id="account-section-notifications"
                    className={styles.sectionBlock}
                    aria-label="Notifications"
                    data-testid="account-section-notifications"
                  >
                    <EmailNotificationsSection userId={user.id} />
                    {displayPrefs && onChangeDisplayPrefs && (
                      <SoundSettingsSection
                        prefs={displayPrefs}
                        onChange={onChangeDisplayPrefs}
                        variant="page"
                      />
                    )}
                  </div>
                )}

                {activeCategory === 'account' && (
                  <section
                    id="account-section-account"
                    className={styles.group}
                    aria-label="Account"
                    data-testid="account-section-account"
                  >
                    <section
                      className={styles.sectionBlock}
                      aria-label="Session"
                    >
                      <div className={styles.sessionRow}>
                        <div className={styles.sectionHeader}>
                          <h2 className={styles.sectionTitle}>Session</h2>
                          <p className={styles.sectionHint}>
                            Signing out returns you to Guest Mode on this
                            browser.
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

                    <div className={styles.sectionBlock}>
                      <DeleteAccountSection
                        userId={user.id}
                        onDeleted={onAccountDeleted}
                      />
                    </div>
                  </section>
                )}
              </div>
            </div>
          )}
        </LobbyPageShell>
      </main>

      {user && portraitModalOpen && (
        <Modal
          size="xl"
          phone="fit"
          onBackdropClick={() => setPortraitModalOpen(false)}
          onEscape={() => setPortraitModalOpen(false)}
          cardClassName={styles.portraitModalCard}
          cardProps={{
            'aria-label': 'Change profile portrait',
            'data-testid': 'portrait-modal',
          }}
        >
          <div className={styles.portraitModalHeader}>
            <h2 className={styles.sectionTitle}>Change Portrait</h2>
            <ModalCloseButton
              aria-label="Close"
              onClick={() => setPortraitModalOpen(false)}
            >
              <X size={16} aria-hidden="true" />
            </ModalCloseButton>
          </div>
          <div className={cx(styles.portraitModalBody, scrollbarStyles.thin)}>
            <PortraitPicker
              hideTitle
              selectedId={portraitIdFromUrl(avatarUrl)}
              onChanged={(msg, nextUrl) => {
                setAvatarUrl(nextUrl);
                onUpdated(user, msg);
                setPortraitModalOpen(false);
              }}
            />
          </div>
        </Modal>
      )}
    </>
  );
};
