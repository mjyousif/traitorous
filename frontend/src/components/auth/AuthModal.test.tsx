// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requestPasswordReset } from '../../lib/accountCredentials';
import {
  conditionalPasskeyAvailable,
  passkeysSupported,
  signInWithPasskey,
} from '../../lib/passkeys';
import { AuthModal } from './AuthModal';

let supabaseConfigured = false;

vi.mock('../../lib/supabase', () => ({
  supabase: null,
  get isSupabaseConfigured() {
    return supabaseConfigured;
  },
  sendMagicLink: vi.fn(),
  signInWithEmailPassword: vi.fn(async () => ({
    user: null,
    error: 'Invalid login credentials',
  })),
  signInWithOAuthProvider: vi.fn(),
  signUpWithEmailPassword: vi.fn(),
}));

vi.mock('../../lib/accountCredentials', () => ({
  requestPasswordReset: vi.fn(async () => ({ sent: true, error: null })),
}));

vi.mock('../../lib/passkeys', () => ({
  passkeysSupported: vi.fn(() => false),
  conditionalPasskeyAvailable: vi.fn(async () => false),
  signInWithPasskey: vi.fn(),
}));

const passkeyUser = {
  id: 'u1',
  user_id: 'u1',
  email: 'p@k.eu',
  displayName: 'Talleyrand',
};

type Tab = 'signin' | 'signup' | 'magic';

const renderModal = (isOpen: boolean, initialTab: Tab) => (
  <AuthModal
    isOpen={isOpen}
    onClose={vi.fn()}
    onSuccess={vi.fn()}
    initialTab={initialTab}
  />
);

const activeTab = () =>
  document
    .querySelector('[data-testid^="auth-tab-"][data-active="true"]')
    ?.textContent?.trim();

describe('AuthModal', () => {
  it('does not render while closed', () => {
    render(renderModal(false, 'signin'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('links the privacy policy in a new tab', () => {
    render(renderModal(true, 'signup'));
    const link = screen.getByTestId('auth-privacy-link');
    expect(link).toHaveAttribute('href', '/privacy');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('says signing in accepts the terms, linked in a new tab', () => {
    render(renderModal(true, 'signin'));
    const link = screen.getByTestId('auth-terms-link');
    expect(link).toHaveAttribute('href', '/terms');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.parentElement).toHaveTextContent(
      'By signing in you agree to our Terms of Service',
    );
  });

  it('opens on the tab it is given', () => {
    render(renderModal(true, 'signup'));
    expect(activeTab()).toBe('Create Account');
  });

  it('opens on the new tab when reopened with a different initialTab', () => {
    const { rerender } = render(renderModal(true, 'signin'));
    expect(activeTab()).toBe('Sign In');

    rerender(renderModal(false, 'signin'));
    rerender(renderModal(true, 'signup'));

    expect(activeTab()).toBe('Create Account');
    expect(
      screen.getByRole('button', { name: 'Create Diplomatic Account' }),
    ).toBeInTheDocument();
  });

  it('switches tab when initialTab changes while it is open', () => {
    const { rerender } = render(renderModal(true, 'signin'));
    rerender(renderModal(true, 'signup'));
    expect(activeTab()).toBe('Create Account');
  });

  it('goes back to initialTab after the player picked another tab and closed it', async () => {
    const user = userEvent.setup();
    const { rerender } = render(renderModal(true, 'signin'));
    await user.click(screen.getByRole('tab', { name: 'Magic Link' }));
    expect(activeTab()).toBe('Magic Link');

    rerender(renderModal(false, 'signin'));
    rerender(renderModal(true, 'signin'));

    expect(activeTab()).toBe('Sign In');
  });

  it('clears the email, password and error from the last opening', async () => {
    const user = userEvent.setup();
    const { rerender } = render(renderModal(true, 'signin'));
    await user.type(screen.getByLabelText(/Email Address/), 'a@b.eu');
    await user.type(screen.getByLabelText(/Password/), 'secret123');
    await user.click(
      screen.getByRole('button', { name: 'Sign In to Chancellery' }),
    );
    expect(
      await screen.findByText('Invalid login credentials'),
    ).toBeInTheDocument();

    rerender(renderModal(false, 'signin'));
    rerender(renderModal(true, 'signin'));

    expect(screen.getByLabelText(/Email Address/)).toHaveValue('');
    expect(screen.getByLabelText(/Password/)).toHaveValue('');
    expect(
      screen.queryByText('Invalid login credentials'),
    ).not.toBeInTheDocument();
  });

  it('requires a public username with 2..24 chars on the Create Account tab', () => {
    render(renderModal(true, 'signup'));
    const usernameInput = screen.getByLabelText('Public Username');
    expect(usernameInput).toBeRequired();
    expect(usernameInput).toHaveAttribute('minlength', '2');
    expect(usernameInput).toHaveAttribute('maxlength', '24');
  });

  it('closes on Escape when idle', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<AuthModal isOpen={true} onClose={onClose} onSuccess={vi.fn()} />);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the local dev badge only when Supabase is not configured and never shows Connected to Supabase Auth', () => {
    supabaseConfigured = false;
    const { rerender } = render(renderModal(true, 'signin'));
    expect(screen.getByText(/Local Dev Auth Mode/)).toBeInTheDocument();
    expect(
      screen.queryByText(/Connected to Supabase Auth/),
    ).not.toBeInTheDocument();

    supabaseConfigured = true;
    rerender(renderModal(true, 'signin'));
    expect(screen.queryByText(/Local Dev Auth Mode/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Connected to Supabase Auth/),
    ).not.toBeInTheDocument();

    supabaseConfigured = false;
  });
});

describe('AuthModal passkeys', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(passkeysSupported).mockReturnValue(true);
    vi.mocked(conditionalPasskeyAvailable).mockResolvedValue(false);
  });

  it('hides the passkey button when passkeys are unavailable', () => {
    vi.mocked(passkeysSupported).mockReturnValue(false);
    render(<AuthModal isOpen={true} onClose={vi.fn()} onSuccess={vi.fn()} />);
    expect(screen.queryByTestId('auth-passkey-signin')).not.toBeInTheDocument();
  });

  it('signs in with a passkey and closes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    vi.mocked(signInWithPasskey).mockResolvedValue({
      user: passkeyUser,
      error: null,
    });
    render(<AuthModal isOpen={true} onClose={onClose} onSuccess={onSuccess} />);

    await user.click(screen.getByTestId('auth-passkey-signin'));

    expect(signInWithPasskey).toHaveBeenCalledWith();
    expect(onSuccess).toHaveBeenCalledWith(
      passkeyUser,
      'Welcome back, Talleyrand!',
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('shows no error when the player dismisses the passkey prompt', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    vi.mocked(signInWithPasskey).mockResolvedValue({
      user: null,
      error: null,
      cancelled: true,
    });
    render(<AuthModal isOpen={true} onClose={onClose} onSuccess={vi.fn()} />);

    await user.click(screen.getByTestId('auth-passkey-signin'));

    await waitFor(() =>
      expect(screen.getByTestId('auth-passkey-signin')).toBeEnabled(),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows the error when the passkey sign-in fails', async () => {
    const user = userEvent.setup();
    vi.mocked(signInWithPasskey).mockResolvedValue({
      user: null,
      error: 'Passkeys are not set up for localhost.',
    });
    render(<AuthModal isOpen={true} onClose={vi.fn()} onSuccess={vi.fn()} />);

    await user.click(screen.getByTestId('auth-passkey-signin'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Passkeys are not set up for localhost.',
    );
  });

  it('signs in when a passkey is picked from the email autofill', async () => {
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    vi.mocked(conditionalPasskeyAvailable).mockResolvedValue(true);
    vi.mocked(signInWithPasskey).mockResolvedValue({
      user: passkeyUser,
      error: null,
    });
    render(<AuthModal isOpen={true} onClose={onClose} onSuccess={onSuccess} />);

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(signInWithPasskey).toHaveBeenCalledWith(
      expect.objectContaining({ conditional: true }),
    );
    expect(onClose).toHaveBeenCalled();
  });
});

describe('AuthModal forgot password', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(passkeysSupported).mockReturnValue(false);
    vi.mocked(requestPasswordReset).mockResolvedValue({
      sent: true,
      error: null,
    });
  });

  it('opens the reset form from Sign In, sends reset, and returns to Sign In', async () => {
    const user = userEvent.setup();
    render(<AuthModal isOpen={true} onClose={vi.fn()} onSuccess={vi.fn()} />);

    await user.type(screen.getByLabelText(/Email Address/), 'alice@b.eu');
    await user.click(screen.getByTestId('auth-forgot-password-btn'));

    expect(screen.getByTestId('auth-forgot-password-form')).toBeInTheDocument();
    expect(screen.getByTestId('auth-reset-identifier-input')).toHaveValue(
      'alice@b.eu',
    );

    await user.clear(screen.getByTestId('auth-reset-identifier-input'));
    await user.type(
      screen.getByTestId('auth-reset-identifier-input'),
      'Metternich',
    );
    await user.click(screen.getByTestId('auth-reset-submit-btn'));

    expect(requestPasswordReset).toHaveBeenCalledWith('Metternich');
    expect(await screen.findByRole('status')).toHaveTextContent(
      'If an account matches that email or username, a password reset link has been sent.',
    );

    await user.click(screen.getByTestId('auth-reset-back-btn'));
    expect(
      screen.queryByTestId('auth-forgot-password-form'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sign In to Chancellery' }),
    ).toBeInTheDocument();
  });

  it('shows rate-limit or server errors on password reset', async () => {
    const user = userEvent.setup();
    vi.mocked(requestPasswordReset).mockResolvedValue({
      sent: false,
      error: 'Too many password reset requests.',
    });
    render(<AuthModal isOpen={true} onClose={vi.fn()} onSuccess={vi.fn()} />);

    await user.click(screen.getByTestId('auth-forgot-password-btn'));
    await user.type(
      screen.getByTestId('auth-reset-identifier-input'),
      'nobody',
    );
    await user.click(screen.getByTestId('auth-reset-submit-btn'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many password reset requests.',
    );
  });
});
