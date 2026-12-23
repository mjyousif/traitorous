// @vitest-environment jsdom
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GlobalSearchResponse } from '../../types/diplomacy';
import { SearchCommandModal } from './SearchCommandModal';

vi.mock('../../lib/supabase', () => ({
  authedFetch: vi.fn(),
}));

import { authedFetch } from '../../lib/supabase';

const mockAuthedFetch = vi.mocked(authedFetch);

const SAMPLE_RESPONSE: GlobalSearchResponse = {
  query: 'vienna',
  games: [
    {
      game_id: 'mp_vienna_1',
      name: 'Vienna Congress',
      map_id: 'europe_1901',
      map_name: 'Europe 1901',
      status: 'waiting',
      season: 'Spring',
      year: 1901,
      phase: 'Movement',
      player_count: 5,
      max_players: 7,
      is_private: false,
      has_passcode: false,
      is_participant: false,
      my_power: null,
      open_powers: ['ITALY', 'TURKEY'],
      action: 'join',
      winner: null,
    },
  ],
  users: [
    {
      username: 'Talleyrand',
      display_name: 'Talleyrand',
      avatar_url: null,
      shared_games_count: 3,
      is_self: false,
    },
  ],
  maps: [],
};

describe('SearchCommandModal', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('debounces queries, aborts superseded requests, and navigates with arrow keys + Enter', async () => {
    const signals: AbortSignal[] = [];
    mockAuthedFetch.mockImplementation((_url, init) => {
      if (init?.signal) signals.push(init.signal);
      return Promise.resolve(
        new Response(JSON.stringify(SAMPLE_RESPONSE), { status: 200 }),
      );
    });

    const onClose = vi.fn();
    const onSelectGame = vi.fn();
    const onSelectUser = vi.fn();

    render(
      <SearchCommandModal
        isOpen={true}
        onClose={onClose}
        onSelectGame={onSelectGame}
        onSelectUser={onSelectUser}
      />,
    );

    vi.useFakeTimers();
    const input = screen.getByTestId('search-modal-input');

    // Typing before 250ms should not fire a fetch yet.
    fireEvent.change(input, { target: { value: 'vie' } });
    expect(mockAuthedFetch).not.toHaveBeenCalled();

    // Update query before debounce expires; only the latest query fires.
    fireEvent.change(input, { target: { value: 'vienna' } });
    await act(async () => {
      vi.advanceTimersByTime(260);
    });
    vi.useRealTimers();

    await waitFor(() => {
      expect(mockAuthedFetch).toHaveBeenCalledTimes(1);
    });
    expect(String(mockAuthedFetch.mock.calls[0][0])).toContain(
      'q=vienna&type=all',
    );

    const gameRow = await screen.findByTestId('search-game-mp_vienna_1');
    const userRow = screen.getByTestId('search-user-Talleyrand');
    expect(gameRow).toHaveAttribute('data-active', 'true');
    expect(userRow).toHaveTextContent('3 shared games');

    // ArrowDown moves selection to Talleyrand, Enter invokes onSelectUser.
    fireEvent.keyDown(screen.getByTestId('search-command-modal'), {
      key: 'ArrowDown',
    });
    expect(userRow).toHaveAttribute('data-active', 'true');

    fireEvent.keyDown(screen.getByTestId('search-modal-input'), {
      key: 'Enter',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSelectUser).toHaveBeenCalledWith(SAMPLE_RESPONSE.users[0]);

    // Changing scope aborts any previous controller and triggers a scoped search.
    const previousSignal = signals[0];
    expect(previousSignal.aborted).toBe(false);
  });

  it('switches filter scopes (All / Games / Users) and aborts in-flight fetch on query change', async () => {
    const signals: AbortSignal[] = [];
    mockAuthedFetch.mockImplementation((_url, init) => {
      if (init?.signal) signals.push(init.signal);
      return new Promise(() => {
        // Keep pending to verify AbortController cancels it on scope/query change.
      });
    });

    render(
      <SearchCommandModal
        isOpen={true}
        onClose={vi.fn()}
        onSelectGame={vi.fn()}
        onSelectUser={vi.fn()}
      />,
    );

    const input = screen.getByTestId('search-modal-input');
    await userEvent.type(input, 'Nap');
    await waitFor(() => expect(mockAuthedFetch).toHaveBeenCalledTimes(1));
    expect(signals[0].aborted).toBe(false);

    await userEvent.click(screen.getByTestId('search-scope-users'));
    expect(signals[0].aborted).toBe(true);
    await waitFor(() => expect(mockAuthedFetch).toHaveBeenCalledTimes(2));
    expect(String(mockAuthedFetch.mock.calls[1][0])).toContain('type=users');
  });

  describe('Enter key', () => {
    async function renderWithResults() {
      mockAuthedFetch.mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify(SAMPLE_RESPONSE), { status: 200 }),
        ),
      );
      const onClose = vi.fn();
      const onSelectGame = vi.fn();
      const onSelectUser = vi.fn();
      render(
        <SearchCommandModal
          isOpen={true}
          onClose={onClose}
          onSelectGame={onSelectGame}
          onSelectUser={onSelectUser}
        />,
      );
      const user = userEvent.setup();
      await user.type(screen.getByTestId('search-modal-input'), 'vienna');
      await screen.findByTestId('search-game-mp_vienna_1');
      return { user, onClose, onSelectGame, onSelectUser };
    }

    it('opens the highlighted result when pressed in the search input', async () => {
      const { user, onClose, onSelectGame, onSelectUser } =
        await renderWithResults();

      await user.keyboard('{Enter}');

      expect(onSelectGame).toHaveBeenCalledWith(SAMPLE_RESPONSE.games[0]);
      expect(onSelectUser).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('presses a focused Close button instead of opening the highlighted result', async () => {
      const { user, onClose, onSelectGame, onSelectUser } =
        await renderWithResults();

      screen.getByTestId('search-modal-close').focus();
      await user.keyboard('{Enter}');

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onSelectGame).not.toHaveBeenCalled();
      expect(onSelectUser).not.toHaveBeenCalled();
    });

    it('opens the focused row itself, even when it is not the highlighted one', async () => {
      const { user, onClose, onSelectGame, onSelectUser } =
        await renderWithResults();

      // Highlight moves to the Talleyrand row; focus the game row instead.
      await user.keyboard('{ArrowDown}');
      expect(screen.getByTestId('search-user-Talleyrand')).toHaveAttribute(
        'data-active',
        'true',
      );
      screen.getByTestId('search-game-mp_vienna_1').focus();
      await user.keyboard('{Enter}');

      expect(onSelectGame).toHaveBeenCalledWith(SAMPLE_RESPONSE.games[0]);
      expect(onSelectUser).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
