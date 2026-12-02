// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AuthUser,
  MultiplayerGameSummary,
  UserProfileResponse,
} from '../../types/diplomacy';
import { UserProfilePage } from './UserProfilePage';

vi.mock('../../lib/supabase', () => ({
  authedFetch: vi.fn(),
}));

import { authedFetch } from '../../lib/supabase';

const mockAuthedFetch = vi.mocked(authedFetch);

const ALICE: AuthUser = {
  id: 'u_alice',
  email: 'alice@example.test',
  displayName: 'Talleyrand',
};

const SELF_PROFILE: UserProfileResponse = {
  username: 'Talleyrand',
  display_name: 'Talleyrand',
  avatar_url: null,
  joined_at: '2026-06-15T00:00:00Z',
  is_self: true,
  stats: {
    games_played: 4,
    solos: 2,
    draws: 0,
    win_rate: 50,
    survived_games: 3,
    survival_rate: 75,
    units_created: 14,
    units_destroyed: 5,
    foreign_supports_given: 8,
    foreign_supports_received: 6,
    favorite_nation: 'FRANCE',
    favorite_nation_games: 3,
  },
  shared_games: [],
  historical_games: {
    items: [
      {
        game_id: 'mp_hist_1',
        name: 'Congress of 1906',
        map_name: 'Europe 1901',
        power: 'FRANCE',
        final_sc_count: 18,
        result: 'Solo',
        winner: 'FRANCE',
        season: 'Fall',
        year: 1906,
        completed_at: '2026-11-10T00:00:00Z',
        created_at: '2026-11-01T00:00:00Z',
      },
    ],
    total: 1,
    page: 1,
    page_size: 10,
  },
};

const OTHER_PROFILE: UserProfileResponse = {
  ...SELF_PROFILE,
  username: 'Metternich',
  display_name: 'Metternich',
  is_self: false,
  shared_games: [
    {
      game_id: 'mp_shared_1',
      name: 'Danube Crisis',
      status: 'active',
      season: 'Fall',
      year: 1903,
      phase: 'Movement',
      is_private: false,
      viewer_power: 'FRANCE',
      target_power: 'AUSTRIA',
      winner: null,
      outcome: null,
      created_at: '2026-11-12T00:00:00Z',
      completed_at: null,
    },
  ],
};

const OPEN_GAME: MultiplayerGameSummary = {
  game_id: 'mp_open_invite',
  name: 'Open Coalition',
  status: 'waiting',
  season: 'Spring',
  year: 1901,
  phase: 'Movement',
  created_by: 'Talleyrand',
  creator_id: 'u_alice',
  created_at: '2026-11-20T00:00:00Z',
  participants: {
    FRANCE: {
      user_id: 'u_alice',
      display_name: 'Talleyrand',
      power: 'FRANCE',
      joined_at: '2026-11-20T00:00:00Z',
    },
  },
  finalized_powers: [],
  is_sandbox: false,
};

describe('UserProfilePage', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('renders self profile with Edit Profile CTA and omits the Shared Games tab', async () => {
    mockAuthedFetch.mockResolvedValueOnce(
      new Response(JSON.stringify(SELF_PROFILE), { status: 200 }),
    );
    const onOpenAccount = vi.fn();
    const onOpenGame = vi.fn();

    render(
      <UserProfilePage
        username={null}
        authUser={ALICE}
        myGames={[OPEN_GAME]}
        onBackToLobby={vi.fn()}
        onOpenAccount={onOpenAccount}
        onOpenAuth={vi.fn()}
        onOpenGame={onOpenGame}
        onHostNewGame={vi.fn()}
      />,
    );

    expect(await screen.findByTestId('profile-display-name')).toHaveTextContent(
      'Talleyrand',
    );
    expect(screen.getByTestId('stat-win-rate')).toHaveTextContent('50%');
    expect(screen.getByTestId('stat-survival-rate')).toHaveTextContent('75%');
    expect(screen.getByTestId('stat-favorite-nation')).toHaveTextContent(
      'France',
    );
    expect(screen.queryByTestId('profile-tab-shared')).not.toBeInTheDocument();

    await userEvent.click(screen.getByTestId('profile-edit-btn'));
    expect(onOpenAccount).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByTestId('historical-replay-mp_hist_1'));
    expect(onOpenGame).toHaveBeenCalledWith('mp_hist_1', { openStats: true });
  });

  it('renders public profile with Shared Games tab and Invite to Game modal', async () => {
    mockAuthedFetch.mockResolvedValueOnce(
      new Response(JSON.stringify(OTHER_PROFILE), { status: 200 }),
    );
    const onHostNewGame = vi.fn();

    render(
      <UserProfilePage
        username="Metternich"
        authUser={ALICE}
        myGames={[OPEN_GAME]}
        onBackToLobby={vi.fn()}
        onOpenAccount={vi.fn()}
        onOpenAuth={vi.fn()}
        onOpenGame={vi.fn()}
        onHostNewGame={onHostNewGame}
      />,
    );

    expect(await screen.findByTestId('profile-display-name')).toHaveTextContent(
      'Metternich',
    );
    await userEvent.click(screen.getByTestId('profile-tab-shared'));
    expect(screen.getByTestId('shared-game-mp_shared_1')).toHaveTextContent(
      'Danube Crisis',
    );

    await userEvent.click(screen.getByTestId('profile-invite-btn'));
    const inviteModal = screen.getByTestId('invite-to-game-modal');
    expect(inviteModal).toHaveTextContent('Open Coalition');
    await userEvent.click(screen.getByTestId('invite-host-new-btn'));
    expect(onHostNewGame).toHaveBeenCalledTimes(1);
  });

  it('shows friendly states on 401 and 404 responses', async () => {
    mockAuthedFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: 'Authentication required.' }), {
        status: 401,
      }),
    );

    const { rerender } = render(
      <UserProfilePage
        username={null}
        authUser={null}
        myGames={[]}
        onBackToLobby={vi.fn()}
        onOpenAccount={vi.fn()}
        onOpenAuth={vi.fn()}
        onOpenGame={vi.fn()}
        onHostNewGame={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('profile-auth-required')).toBeInTheDocument();
    });

    mockAuthedFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: 'User not found.' }), {
        status: 404,
      }),
    );

    rerender(
      <UserProfilePage
        username="Nobody"
        authUser={null}
        myGames={[]}
        onBackToLobby={vi.fn()}
        onOpenAccount={vi.fn()}
        onOpenAuth={vi.fn()}
        onOpenGame={vi.fn()}
        onHostNewGame={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('profile-not-found')).toBeInTheDocument();
    });
  });
});
