// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { passkeysSupported } from '../../lib/passkeys';
import { loadOwnAvatarUrl } from '../../lib/portraits';
import { updateAccountDisplayName } from '../../lib/supabase';
import type { AuthUser } from '../../types/diplomacy';
import { AccountSettingsPage } from './AccountSettingsPage';

vi.mock('../../lib/supabase', () => ({
  supabase: null,
  updateAccountDisplayName: vi.fn(),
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

describe('AccountSettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(passkeysSupported).mockReturnValue(false);
    vi.mocked(loadOwnAvatarUrl).mockResolvedValue(null);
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

  it('saves username changes, updates header avatar on portrait pick, and signs out', async () => {
    const onUpdated = vi.fn();
    const onSignOut = vi.fn();
    vi.mocked(updateAccountDisplayName).mockResolvedValue({
      user: { ...baseUser, displayName: 'Talleyrand' },
      error: null,
    });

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

    expect(screen.getByTestId('account-email')).toHaveTextContent(
      'real.person@gmail.com',
    );
    const input = screen.getByLabelText('Public Username');
    expect(input).toHaveValue('Metternich');

    await userEvent.clear(input);
    await userEvent.type(input, 'Talleyrand');
    await userEvent.click(
      screen.getByRole('button', { name: /Save Username/i }),
    );
    expect(onUpdated).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: 'Talleyrand' }),
      'Username updated to Talleyrand.',
    );

    await userEvent.click(
      screen.getByRole('button', { name: 'Pick Pershing' }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('settings-avatar-img')).toHaveAttribute(
        'src',
        '/portraits/pershing.jpg',
      ),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Sign Out' }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it('shows passkey settings only when supported', () => {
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
    expect(screen.getByTestId('account-passkeys')).toBeInTheDocument();
    expect(screen.getByTestId('account-signin-section')).toBeInTheDocument();
  });

  it('groups settings into Profile, Security, Notifications and Account with a jump nav', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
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
    for (const id of ['profile', 'security', 'notifications', 'account']) {
      expect(screen.getByTestId(`account-section-${id}`)).toBeInTheDocument();
    }
    expect(
      screen.getByTestId('account-email-notifications'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('account-nav-security'));
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});
