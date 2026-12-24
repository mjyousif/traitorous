// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { passkeysSupported } from '../../lib/passkeys';
import { loadOwnAvatarUrl } from '../../lib/portraits';
import {
  loadOwnFullName,
  updateAccountDisplayName,
  updateAccountFullName,
} from '../../lib/supabase';
import type { AuthUser } from '../../types/diplomacy';
import { DEFAULT_DISPLAY_PREFS } from '../../utils/displayPrefs';
import { AccountSettingsPage } from './AccountSettingsPage';

vi.mock('../../lib/supabase', () => ({
  supabase: null,
  loadOwnFullName: vi.fn(),
  updateAccountDisplayName: vi.fn(),
  updateAccountFullName: vi.fn(),
}));

vi.mock('../../lib/passkeys', () => ({
  passkeysSupported: vi.fn(() => false),
}));

vi.mock('../../lib/portraits', () => ({
  loadOwnAvatarUrl: vi.fn(),
  saveAccountPortrait: vi.fn(),
}));

vi.mock('./EmailNotificationsSection', () => ({
  EmailNotificationsSection: () => (
    <div data-testid="account-email-notifications" />
  ),
}));

vi.mock('./PasskeysSection', () => ({
  PasskeysSection: () => <div data-testid="account-passkeys" />,
}));

vi.mock('./PortraitPicker', () => ({
  PortraitPicker: ({
    selectedId,
    onChanged,
  }: {
    selectedId?: string | null;
    onChanged: (msg: string, avatarUrl: string | null) => void;
  }) => (
    <div data-testid="portrait-picker" data-selected={selectedId ?? ''}>
      <button
        type="button"
        onClick={() =>
          onChanged(
            'Portrait set to John J. Pershing.',
            '/portraits/pershing.jpg',
          )
        }
      >
        Pick Pershing
      </button>
    </div>
  ),
}));

const baseUser: AuthUser = {
  id: 'user-1',
  user_id: 'user-1',
  email: 'real.person@gmail.com',
  displayName: 'Metternich',
  needsUsernameSetup: false,
};

/** The page in an app that hands the saved user straight back to it. */
function PageWithSavedUser() {
  const [user, setUser] = useState(baseUser);
  return (
    <AccountSettingsPage
      user={user}
      onBackToLobby={vi.fn()}
      onOpenProfile={vi.fn()}
      onOpenAuth={vi.fn()}
      onUpdated={setUser}
      onSignOut={vi.fn()}
      onAccountDeleted={vi.fn()}
    />
  );
}

describe('AccountSettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(passkeysSupported).mockReturnValue(false);
    vi.mocked(loadOwnAvatarUrl).mockResolvedValue(null);
    vi.mocked(loadOwnFullName).mockResolvedValue(null);
  });

  it('prompts guest users to sign in', async () => {
    const onOpenAuth = vi.fn();
    render(
      <AccountSettingsPage
        user={null}
        onBackToLobby={vi.fn()}
        onOpenProfile={vi.fn()}
        onOpenAuth={onOpenAuth}
        onUpdated={vi.fn()}
        onSignOut={vi.fn()}
        onAccountDeleted={vi.fn()}
      />,
    );

    expect(screen.getByTestId('settings-auth-required')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: /Sign In \/ Register/i }),
    );
    expect(onOpenAuth).toHaveBeenCalledTimes(1);
  });

  it('saves name changes, username changes, updates header avatar on portrait pick, and signs out', async () => {
    const onUpdated = vi.fn();
    const onSignOut = vi.fn();
    vi.mocked(updateAccountFullName).mockResolvedValue({
      user: { ...baseUser, fullName: 'Klemens von Metternich' },
      fullName: 'Klemens von Metternich',
      error: null,
    });
    vi.mocked(updateAccountDisplayName).mockImplementation(async (u) => ({
      user: { ...u, displayName: 'Talleyrand' },
      error: null,
    }));

    render(
      <AccountSettingsPage
        user={baseUser}
        onBackToLobby={vi.fn()}
        onOpenProfile={vi.fn()}
        onOpenAuth={vi.fn()}
        onUpdated={onUpdated}
        onSignOut={onSignOut}
        onAccountDeleted={vi.fn()}
      />,
    );

    expect(screen.getByTestId('account-email')).toHaveValue(
      'real.person@gmail.com',
    );

    const nameInput = screen.getByLabelText('Name');
    await userEvent.type(nameInput, 'Klemens von Metternich');
    const input = screen.getByLabelText('Public Username');
    expect(input).toHaveValue('Metternich');

    await userEvent.clear(input);
    await userEvent.type(input, 'Talleyrand');
    await userEvent.click(screen.getByTestId('settings-update-profile-btn'));
    expect(onUpdated).toHaveBeenCalledWith(
      expect.objectContaining({
        fullName: 'Klemens von Metternich',
        displayName: 'Talleyrand',
      }),
      'Name updated to Klemens von Metternich. Username updated to Talleyrand.',
    );

    await userEvent.click(screen.getByTestId('settings-avatar-btn'));
    expect(screen.getByTestId('portrait-modal')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Pick Pershing' }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('settings-avatar-img')).toHaveAttribute(
        'src',
        '/portraits/pershing.jpg',
      ),
    );
    expect(screen.queryByTestId('portrait-modal')).not.toBeInTheDocument();

    await userEvent.click(screen.getByTestId('account-category-account'));
    await userEvent.click(screen.getByRole('button', { name: 'Sign Out' }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it('keeps the error and the typed username when only the name saves (#1098)', async () => {
    vi.mocked(updateAccountFullName).mockImplementation(async (u) => ({
      user: { ...u, fullName: 'Klemens' },
      fullName: 'Klemens',
      error: null,
    }));
    vi.mocked(updateAccountDisplayName).mockResolvedValue({
      user: null,
      error: 'That username is taken.',
    });
    render(<PageWithSavedUser />);

    await userEvent.type(screen.getByLabelText('Name'), 'Klemens');
    const username = screen.getByLabelText('Public Username');
    await userEvent.clear(username);
    await userEvent.type(username, 'Talleyrand');
    await userEvent.click(screen.getByTestId('settings-update-profile-btn'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That username is taken.',
    );
    expect(username).toHaveValue('Talleyrand');
    expect(screen.getByLabelText('Name')).toHaveValue('Klemens');
    expect(screen.getByTestId('settings-update-profile-btn')).toBeEnabled();
  });

  it('shows passkey settings under Password when supported', async () => {
    vi.mocked(passkeysSupported).mockReturnValue(true);
    render(
      <AccountSettingsPage
        user={baseUser}
        onBackToLobby={vi.fn()}
        onOpenProfile={vi.fn()}
        onOpenAuth={vi.fn()}
        onUpdated={vi.fn()}
        onSignOut={vi.fn()}
        onAccountDeleted={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByTestId('account-category-password'));
    expect(screen.getByTestId('account-signin-section')).toBeInTheDocument();
    expect(screen.getByTestId('account-passkeys')).toBeInTheDocument();
  });

  it('switches categories between Identity, Notifications, and Account', async () => {
    const onChangeDisplayPrefs = vi.fn();
    render(
      <AccountSettingsPage
        user={baseUser}
        displayPrefs={DEFAULT_DISPLAY_PREFS}
        onChangeDisplayPrefs={onChangeDisplayPrefs}
        onBackToLobby={vi.fn()}
        onOpenProfile={vi.fn()}
        onOpenAuth={vi.fn()}
        onUpdated={vi.fn()}
        onSignOut={vi.fn()}
        onAccountDeleted={vi.fn()}
      />,
    );
    expect(screen.getByTestId('account-section-profile')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('account-category-notifications'));
    expect(
      screen.getByTestId('account-email-notifications'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('sound-effects-toggle'));
    expect(onChangeDisplayPrefs).toHaveBeenCalledWith({
      soundNotifications: false,
    });
    await userEvent.click(
      screen.getByRole('radio', { name: 'Only in a background tab' }),
    );
    expect(onChangeDisplayPrefs).toHaveBeenCalledWith({
      soundWhen: 'background',
    });
    await userEvent.click(screen.getByTestId('account-category-account'));
    expect(screen.getByTestId('account-section-account')).toBeInTheDocument();
    expect(screen.queryByTestId('account-section-nav')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('settings-view-profile-btn'),
    ).not.toBeInTheDocument();
  });
});
