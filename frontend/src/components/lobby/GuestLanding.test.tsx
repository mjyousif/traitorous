// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GuestLanding, type GuestLandingProps } from './GuestLanding';
import { browseRow } from './lobby.testkit';

const mockSendIdentifierMagicLink = vi.fn();
const mockCompleteLocalMagicLinkByIdentifier = vi.fn();
const mockLoginWithIdentifier = vi.fn();
const mockRequestPasswordReset = vi.fn();
const mockSignInWithOAuthProvider = vi.fn();
const mockSignInWithPasskey = vi.fn();
const mockUpdateAccountDisplayName = vi.fn();
let mockSupabaseConfigured = true;
let mockPasskeysSupported = false;
let mockConditionalPasskeyAvailable = false;

vi.mock('../../lib/accountCredentials', () => ({
  requestPasswordReset: (...args: unknown[]) =>
    mockRequestPasswordReset(...args),
}));

vi.mock('../../lib/accountEmail', () => ({
  sendIdentifierMagicLink: (...args: unknown[]) =>
    mockSendIdentifierMagicLink(...args),
  completeLocalMagicLinkByIdentifier: (...args: unknown[]) =>
    mockCompleteLocalMagicLinkByIdentifier(...args),
  loginWithIdentifier: (...args: unknown[]) => mockLoginWithIdentifier(...args),
}));

vi.mock('../../lib/supabase', () => ({
  get isSupabaseConfigured() {
    return mockSupabaseConfigured;
  },
  supabase: null,
  signInWithOAuthProvider: (...args: unknown[]) =>
    mockSignInWithOAuthProvider(...args),
  updateAccountDisplayName: (...args: unknown[]) =>
    mockUpdateAccountDisplayName(...args),
}));

vi.mock('../../lib/passkeys', () => ({
  passkeysSupported: () => mockPasskeysSupported,
  conditionalPasskeyAvailable: async () => mockConditionalPasskeyAvailable,
  signInWithPasskey: (...args: unknown[]) => mockSignInWithPasskey(...args),
}));

function stubBrowseFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: async () => ({
        games: [browseRow({ game_id: 'mp_watch', name: 'Vienna Watch' })],
        total: 1,
        page: 1,
        page_size: 20,
      }),
    })),
  );
}

function setup(over: Partial<GuestLandingProps> = {}) {
  const props: GuestLandingProps = {
    loadingGames: false,
    onRefreshGames: vi.fn(),
    onOpenAuth: vi.fn(),
    onAuthSuccess: vi.fn(),
    onJoinOrEnterGame: vi.fn(async () => {}),
    onWatchGame: vi.fn(async () => {}),
    ...over,
  };
  render(<GuestLanding {...props} />);
  return { props, user: userEvent.setup() };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockSupabaseConfigured = true;
  mockPasskeysSupported = false;
  mockConditionalPasskeyAvailable = false;
  stubBrowseFetch();
});

describe('GuestLanding', () => {
  it('renders the title, subtext, auth providers, email-or-username box, and spectatable games', async () => {
    setup();
    expect(
      screen.getByRole('heading', { name: 'TRAITOROUS' }),
    ).toBeInTheDocument();
    expect(screen.getByText('The Chancellery of Europe')).toBeInTheDocument();
    expect(screen.queryByText('STANDARD 1901 EUROPE')).not.toBeInTheDocument();
    expect(screen.queryByText('DATC ADJUDICATOR')).not.toBeInTheDocument();

    expect(screen.getByTestId('landing-passkey-btn')).toHaveTextContent(
      'Sign in with a passkey',
    );
    expect(screen.getByTestId('landing-google-btn')).toHaveTextContent(
      'Continue with Google',
    );
    expect(screen.getByTestId('landing-discord-btn')).toHaveTextContent(
      'Continue with Discord',
    );
    expect(screen.getByTestId('landing-email-input')).toHaveAttribute(
      'placeholder',
      'Email or username',
    );
    expect(
      screen.getByRole('heading', { name: 'Spectate a Public Game' }),
    ).toBeInTheDocument();

    expect(await screen.findByText('Vienna Watch')).toBeInTheDocument();
    expect(screen.getByText('Fall 1903 Movement')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Seats' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Join' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Spectate' }),
    ).toBeInTheDocument();
  });

  it('spectates a public game and auto-refreshes every 10 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { props, user } = setup();
      await screen.findByText('Vienna Watch');
      const callsBefore = vi.mocked(fetch).mock.calls.length;

      await user.click(screen.getByRole('button', { name: 'Spectate' }));
      expect(props.onWatchGame).toHaveBeenCalledWith('mp_watch');

      await vi.advanceTimersByTimeAsync(10_000);
      await waitFor(() => {
        expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(callsBefore);
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends a magic link for an email and shows local link when unconfigured', async () => {
    mockSupabaseConfigured = false;
    mockSendIdentifierMagicLink.mockResolvedValue({ error: null, sent: true });
    mockCompleteLocalMagicLinkByIdentifier.mockReturnValue({
      error: null,
      sent: true,
    });
    const { user } = setup();

    await user.type(
      screen.getByTestId('landing-email-input'),
      'Ada@Example.com',
    );
    await user.click(screen.getByTestId('landing-submit-btn'));

    expect(mockSendIdentifierMagicLink).not.toHaveBeenCalled();
    const chooseCard = await screen.findByTestId('landing-choose-method');
    expect(screen.queryByTestId('landing-passkey-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('landing-google-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('landing-discord-btn')).not.toBeInTheDocument();
    expect(chooseCard).toHaveTextContent('Sign in or create an account');
    expect(chooseCard).toHaveTextContent(
      'New here? The magic link will create your account.',
    );
    expect(screen.getByTestId('landing-send-magic-link-btn')).toHaveTextContent(
      'Email me a magic link',
    );
    await user.click(screen.getByTestId('landing-send-magic-link-btn'));

    expect(mockSendIdentifierMagicLink).toHaveBeenCalledWith('Ada@Example.com');
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Check your emailWe sent a magic link to ada@example.com.',
    );
    expect(screen.queryByTestId('landing-submit-btn')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('landing-local-magic-link-btn'));
    expect(mockCompleteLocalMagicLinkByIdentifier).toHaveBeenCalledWith(
      'ada@example.com',
    );
  });

  it('sends a magic link for a username without revealing any email', async () => {
    mockSendIdentifierMagicLink.mockResolvedValue({ error: null, sent: true });
    const { user } = setup();

    await user.type(screen.getByTestId('landing-email-input'), 'Metternich');
    await user.click(screen.getByTestId('landing-submit-btn'));
    await user.click(await screen.findByTestId('landing-send-magic-link-btn'));

    expect(mockSendIdentifierMagicLink).toHaveBeenCalledWith('Metternich');
    expect(await screen.findByRole('status')).toHaveTextContent(
      'If an account matches Metternich, we sent a magic link to its email.',
    );
  });

  it('switches to password sign-in when Continue with password is clicked after Continue without sending a magic link', async () => {
    mockLoginWithIdentifier.mockResolvedValue({
      user: { id: 'u1', email: 'ada@example.com', displayName: 'Ada' },
      error: null,
    });
    const { props, user } = setup();

    await user.type(screen.getByTestId('landing-email-input'), 'Ada');
    await user.click(screen.getByTestId('landing-submit-btn'));
    await user.click(await screen.findByTestId('landing-password-mode-btn'));
    expect(mockSendIdentifierMagicLink).not.toHaveBeenCalled();

    expect(
      await screen.findByTestId('landing-password-header'),
    ).toHaveTextContent('Sign in with password');
    expect(screen.getByTestId('landing-submit-btn')).toBeDisabled();
    await user.type(screen.getByTestId('landing-password-input'), 'secret123');
    expect(screen.getByTestId('landing-submit-btn')).toBeEnabled();
    await user.click(screen.getByTestId('landing-submit-btn'));

    await waitFor(() => {
      expect(mockLoginWithIdentifier).toHaveBeenCalledWith('Ada', 'secret123');
      expect(props.onAuthSuccess).toHaveBeenCalledWith(
        { id: 'u1', email: 'ada@example.com', displayName: 'Ada' },
        'Welcome back, Ada!',
      );
    });
  });

  it('replaces auth buttons and email with public username setup when pendingUser is set', async () => {
    const pending = {
      id: 'local_oauth_google',
      email: 'commander.google@diplomacy.local',
      displayName: 'Envoy',
      needsUsernameSetup: true,
    };
    mockUpdateAccountDisplayName.mockResolvedValue({
      user: {
        ...pending,
        displayName: 'Metternich',
        needsUsernameSetup: false,
      },
      error: null,
    });
    const onSkipUsernameSetup = vi.fn();
    const { props, user } = setup({
      pendingUser: pending,
      onSkipUsernameSetup,
    });

    expect(
      screen.getByRole('heading', { name: 'Choose your public username' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('landing-pending-email')).toHaveTextContent(
      'commander.google@diplomacy.local',
    );
    expect(screen.queryByTestId('landing-passkey-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('landing-google-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('landing-discord-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('landing-email-input')).not.toBeInTheDocument();

    await user.type(
      screen.getByTestId('landing-public-username-input'),
      'Metternich',
    );
    await user.click(screen.getByTestId('landing-set-username-btn'));

    await waitFor(() => {
      expect(mockUpdateAccountDisplayName).toHaveBeenCalledWith(
        pending,
        'Metternich',
      );
      expect(props.onAuthSuccess).toHaveBeenCalledWith(
        { ...pending, displayName: 'Metternich', needsUsernameSetup: false },
        'Username updated to Metternich.',
      );
    });

    await user.click(screen.getByTestId('landing-skip-username-btn'));
    expect(onSkipUsernameSetup).toHaveBeenCalledTimes(1);
  });

  it('lets a new player keep the generated username', async () => {
    const pending = {
      id: 'user-new',
      email: 'new@example.test',
      displayName: 'Envoy 4821',
      needsUsernameSetup: true,
    };
    mockUpdateAccountDisplayName.mockResolvedValue({
      user: { ...pending, needsUsernameSetup: false },
      error: null,
    });
    const { user } = setup({ pendingUser: pending });

    expect(screen.getByTestId('landing-public-username-input')).toHaveValue(
      'Envoy 4821',
    );
    await user.click(screen.getByTestId('landing-set-username-btn'));
    await waitFor(() =>
      expect(mockUpdateAccountDisplayName).toHaveBeenCalledWith(
        pending,
        'Envoy 4821',
      ),
    );
  });

  it('supports Forgot password? from the password step and handles errors', async () => {
    mockRequestPasswordReset
      .mockResolvedValueOnce({
        sent: false,
        error: 'Too many password reset requests.',
      })
      .mockResolvedValueOnce({ sent: true, error: null });
    const { user } = setup();

    await user.type(screen.getByTestId('landing-email-input'), 'Metternich');
    await user.click(screen.getByTestId('landing-submit-btn'));
    await user.click(await screen.findByTestId('landing-password-mode-btn'));

    await user.click(screen.getByTestId('landing-forgot-password-btn'));
    expect(screen.getByTestId('landing-reset-header')).toHaveTextContent(
      'Reset password',
    );
    expect(screen.getByTestId('landing-email-input')).toHaveValue('Metternich');

    await user.click(screen.getByTestId('landing-submit-btn'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many password reset requests.',
    );

    await user.click(screen.getByTestId('landing-submit-btn'));
    expect(mockRequestPasswordReset).toHaveBeenCalledWith('Metternich');
    expect(await screen.findByTestId('landing-reset-sent')).toHaveTextContent(
      'If an account matches that email or username, a password reset link has been sent.',
    );

    await user.click(screen.getByTestId('landing-reset-back-btn'));
    expect(screen.getByTestId('landing-password-header')).toHaveTextContent(
      'Sign in with password',
    );
  });

  it('does not show an unprompted error banner when background conditional passkey autofill fails', async () => {
    mockPasskeysSupported = true;
    mockConditionalPasskeyAvailable = true;
    mockSignInWithPasskey.mockResolvedValue({
      user: null,
      cancelled: false,
      error: "Passkeys aren't set up for localhost.",
    });
    setup();
    await waitFor(() => {
      expect(mockSignInWithPasskey).toHaveBeenCalledWith(
        expect.objectContaining({ conditional: true }),
      );
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
