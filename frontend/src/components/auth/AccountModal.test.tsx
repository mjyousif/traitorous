// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { passkeysSupported } from '../../lib/passkeys';
import { updateAccountDisplayName } from '../../lib/supabase';
import type { AuthUser } from '../../types/diplomacy';
import { AccountModal } from './AccountModal';

vi.mock('../../lib/supabase', () => ({
  updateAccountDisplayName: vi.fn(),
}));

vi.mock('../../lib/passkeys', () => ({
  passkeysSupported: vi.fn(() => false),
}));

// The section has its own tests; here only whether it shows.
vi.mock('./PasskeysSection', () => ({
  PasskeysSection: () => <div data-testid="account-passkeys" />,
}));

// Its own tests cover it; here it only needs to render.
vi.mock('./PortraitPicker', () => ({
  PortraitPicker: () => <div data-testid="account-portrait" />,
}));

const mockedUpdate = vi.mocked(updateAccountDisplayName);

const baseUser: AuthUser = {
  id: 'user-1',
  user_id: 'user-1',
  email: 'real.person@gmail.com',
  displayName: 'Envoy',
  needsUsernameSetup: true,
};

describe('AccountModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(passkeysSupported).mockReturnValue(false);
  });

  it('shows onboarding prompt and saves a new username', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onUpdated = vi.fn();
    const onSignOut = vi.fn();

    mockedUpdate.mockResolvedValue({
      user: {
        ...baseUser,
        displayName: 'Talleyrand',
        needsUsernameSetup: false,
      },
      error: null,
    });

    render(
      <AccountModal
        isOpen={true}
        user={baseUser}
        onboarding={true}
        onClose={onClose}
        onUpdated={onUpdated}
        onSignOut={onSignOut}
      />,
    );

    expect(screen.getByText('Choose Your Public Username')).toBeInTheDocument();
    const input = screen.getByLabelText('Public Username');
    expect(input).toHaveValue('');

    await user.type(input, 'Talleyrand');
    await user.click(screen.getByRole('button', { name: /Set Username/i }));

    expect(mockedUpdate).toHaveBeenCalledWith(baseUser, 'Talleyrand');
    expect(onUpdated).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: 'Talleyrand' }),
      'Username updated to Talleyrand.',
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('pre-fills existing username in account settings mode and supports sign out', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onUpdated = vi.fn();
    const onSignOut = vi.fn();

    render(
      <AccountModal
        isOpen={true}
        user={{
          ...baseUser,
          displayName: 'Metternich',
          needsUsernameSetup: false,
        }}
        onboarding={false}
        onClose={onClose}
        onUpdated={onUpdated}
        onSignOut={onSignOut}
      />,
    );

    expect(screen.getByText('Account Settings')).toBeInTheDocument();
    expect(screen.getByLabelText('Public Username')).toHaveValue('Metternich');

    await user.click(screen.getByRole('button', { name: 'Sign Out' }));
    expect(onClose).toHaveBeenCalled();
    expect(onSignOut).toHaveBeenCalled();
  });

  it('shows validation or server error without closing', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    mockedUpdate.mockResolvedValue({
      user: null,
      error: 'Username must be between 2 and 24 characters.',
    });

    render(
      <AccountModal
        isOpen={true}
        user={baseUser}
        onboarding={true}
        onClose={onClose}
        onUpdated={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText('Public Username'), 'AB');
    await user.click(screen.getByRole('button', { name: /Set Username/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Username must be between 2 and 24 characters.',
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Escape when not submitting', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <AccountModal
        isOpen={true}
        user={baseUser}
        onboarding={false}
        onClose={onClose}
        onUpdated={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows passkey settings in account settings when passkeys are available', () => {
    vi.mocked(passkeysSupported).mockReturnValue(true);
    render(
      <AccountModal
        isOpen={true}
        user={{ ...baseUser, needsUsernameSetup: false }}
        onboarding={false}
        onClose={vi.fn()}
        onUpdated={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );
    expect(screen.getByTestId('account-passkeys')).toBeInTheDocument();
  });

  it('hides passkey settings while onboarding and when passkeys are unavailable', () => {
    vi.mocked(passkeysSupported).mockReturnValue(true);
    const { rerender } = render(
      <AccountModal
        isOpen={true}
        user={baseUser}
        onboarding={true}
        onClose={vi.fn()}
        onUpdated={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('account-passkeys')).not.toBeInTheDocument();

    vi.mocked(passkeysSupported).mockReturnValue(false);
    rerender(
      <AccountModal
        isOpen={true}
        user={baseUser}
        onboarding={false}
        onClose={vi.fn()}
        onUpdated={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('account-passkeys')).not.toBeInTheDocument();
  });
});
