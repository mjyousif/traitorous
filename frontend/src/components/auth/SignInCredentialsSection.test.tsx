// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  updateAccountEmail,
  updateAccountPassword,
} from '../../lib/accountCredentials';
import type { AuthUser } from '../../types/diplomacy';
import { SignInCredentialsSection } from './SignInCredentialsSection';

vi.mock('../../lib/accountCredentials', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../lib/accountCredentials')>();
  return {
    MIN_PASSWORD_LEN: 6,
    hasPasswordIdentity: actual.hasPasswordIdentity,
    updateAccountPassword: vi.fn(),
    updateAccountEmail: vi.fn(),
  };
});

const baseUser: AuthUser = {
  id: 'u1',
  user_id: 'u1',
  email: 'old@chancellery.eu',
  displayName: 'Metternich',
};

describe('SignInCredentialsSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('updates password and clears inputs on success', async () => {
    const user = userEvent.setup();
    const onUpdated = vi.fn();
    vi.mocked(updateAccountPassword).mockResolvedValue({ error: null });

    render(<SignInCredentialsSection user={baseUser} onUpdated={onUpdated} />);

    const newPwd = screen.getByLabelText('New Password');
    const confirmPwd = screen.getByLabelText('Confirm New Password');
    await user.type(newPwd, 'secret123');
    await user.type(confirmPwd, 'secret123');
    await user.click(screen.getByTestId('settings-update-password-btn'));

    expect(updateAccountPassword).toHaveBeenCalledWith(
      'secret123',
      'secret123',
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Password updated.',
    );
    expect(onUpdated).toHaveBeenCalledWith(baseUser, 'Password updated.');
    expect(newPwd).toHaveValue('');
    expect(confirmPwd).toHaveValue('');
  });

  it('requests email change and shows dual-confirmation notice', async () => {
    const user = userEvent.setup();
    const onUpdated = vi.fn();
    vi.mocked(updateAccountEmail).mockResolvedValue({
      error: null,
      message:
        'Confirmation links sent to both your current and new email addresses. Confirm both to finish the change.',
    });

    render(<SignInCredentialsSection user={baseUser} onUpdated={onUpdated} />);

    const emailInput = screen.getByLabelText('New Email Address');
    await user.type(emailInput, 'new@chancellery.eu');
    await user.click(screen.getByTestId('settings-change-email-btn'));

    expect(updateAccountEmail).toHaveBeenCalledWith(
      'new@chancellery.eu',
      'old@chancellery.eu',
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Confirmation links sent to both your current and new email addresses.',
    );
    expect(emailInput).toHaveValue('');
  });

  it('displays password and email errors', async () => {
    const user = userEvent.setup();
    vi.mocked(updateAccountPassword).mockResolvedValue({
      error: 'Passwords do not match.',
    });
    vi.mocked(updateAccountEmail).mockResolvedValue({
      error: 'Please enter a different email address.',
    });

    render(<SignInCredentialsSection user={baseUser} onUpdated={vi.fn()} />);

    await user.type(screen.getByLabelText('New Password'), 'secret123');
    await user.type(screen.getByLabelText('Confirm New Password'), 'different');
    await user.click(screen.getByTestId('settings-update-password-btn'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Passwords do not match.',
    );

    await user.type(
      screen.getByLabelText('New Email Address'),
      'old@chancellery.eu',
    );
    await user.click(screen.getByTestId('settings-change-email-btn'));
    const alerts = await screen.findAllByRole('alert');
    expect(alerts[1]).toHaveTextContent(
      'Please enter a different email address.',
    );
  });

  it('shows Set a Traitorous Password with Google/Discord note for OAuth-only accounts', async () => {
    const user = userEvent.setup();
    const onUpdated = vi.fn();
    vi.mocked(updateAccountPassword).mockResolvedValue({ error: null });
    const oauthUser: AuthUser = {
      ...baseUser,
      authProviders: ['google'],
    };
    const { rerender } = render(
      <SignInCredentialsSection user={oauthUser} onUpdated={onUpdated} />,
    );
    expect(
      screen.getByTestId('settings-change-password-form'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Set a Traitorous Password' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/does not affect your Google or Discord password/i),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('settings-update-password-btn'),
    ).toHaveTextContent('Set Password');
    expect(
      screen.getByTestId('settings-change-email-form'),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText('New Password'), 'secret123');
    await user.type(screen.getByLabelText('Confirm New Password'), 'secret123');
    await user.click(screen.getByTestId('settings-update-password-btn'));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Traitorous password set.',
    );
    expect(onUpdated).toHaveBeenCalledWith(
      oauthUser,
      'Traitorous password set.',
    );

    rerender(
      <SignInCredentialsSection
        user={{ ...baseUser, authProviders: ['google', 'email'] }}
        onUpdated={vi.fn()}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Change Password' }),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('settings-update-password-btn'),
    ).toHaveTextContent('Update Password');
  });
});
