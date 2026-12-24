// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LobbyView } from './LobbyView';
import { joinPanel, openJoin, resetLobbyEnv, setup } from './LobbyView.testkit';

function stubUnlock(gameId: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        game_id: gameId,
        name: 'Secret Table',
        map_id: 'classic',
        status: 'pregame',
        season: 'Spring',
        year: 1901,
        phase: 'Movement',
        created_by: 'Hosty',
        created_at: '2026-01-01T00:00:00Z',
        participants: {},
        surrendered_participants: [],
        finalized_powers: [],
        required_powers: [],
        is_sandbox: false,
        is_private: true,
        has_passcode: true,
        max_players: 7,
      }),
    })),
  );
}

beforeEach(resetLobbyEnv);
afterEach(() => vi.unstubAllGlobals());

describe('LobbyView Join page', () => {
  it('shows Public (Multiplayer Lobbies) and Private (Join with code) on /join', async () => {
    const { user } = setup();
    expect(joinPanel()).not.toBeInTheDocument();
    await user.click(screen.getByTestId('btn-join-game'));
    expect(joinPanel()).toBeInTheDocument();
    expect(screen.getByTestId('game-browser')).toBeVisible();
    expect(screen.queryByTestId('join-with-code-card')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('join-mode-private'));
    const panel = screen.getByTestId('join-tab-panel');
    expect(within(panel).getByTestId('join-with-code-card')).toBeVisible();
    expect(screen.queryByTestId('game-browser')).not.toBeInTheDocument();
  });

  it('keeps what was typed when switching away to Games and back', async () => {
    const { user } = setup();
    openJoin();
    await user.type(screen.getByLabelText('Game ID'), 'mp_1');
    await user.click(screen.getByTestId('lobby-tab-games'));
    expect(joinPanel()).not.toBeInTheDocument();
    openJoin();
    expect(screen.getByLabelText('Game ID')).toHaveValue('mp_1');
  });

  it('drops an old error when returning to /join', async () => {
    stubUnlock('mp_1');
    const onJoinOrEnterGame = vi.fn().mockRejectedValue(new Error('No seat'));
    const { user } = setup({ onJoinOrEnterGame });
    openJoin();
    await user.type(screen.getByLabelText('Game ID'), 'mp_1');
    await user.click(screen.getByTestId('join-code-unlock'));
    await screen.findByTestId('join-code-claim');
    await user.click(screen.getByTestId('join-code-claim'));
    expect(screen.getByTestId('join-code-error')).toBeInTheDocument();
    await user.click(screen.getByTestId('lobby-tab-games'));
    openJoin();
    expect(screen.queryByTestId('join-code-error')).not.toBeInTheDocument();
  });

  it('switches to Private on /join with the Game ID from a link, asking for the passcode', async () => {
    stubUnlock('mp_link');
    const onPasscodeRequestShown = vi.fn();
    const onWatchGame = vi.fn(async () => {});
    const { user, view, props } = setup({
      passcodeRequest: { gameId: 'mp_link' },
      onPasscodeRequestShown,
      onWatchGame,
    });
    const panel = screen.getByTestId('join-tab-panel');
    expect(within(panel).getByLabelText('Game ID')).toHaveValue('mp_link');
    expect(within(panel).getByLabelText(/Passcode/)).toHaveValue('');
    expect(onPasscodeRequestShown).toHaveBeenCalledTimes(1);
    view.rerender(<LobbyView {...props} passcodeRequest={null} />);

    await user.type(within(panel).getByLabelText(/Passcode/), 'pw');
    await user.click(within(panel).getByTestId('join-code-unlock'));
    await within(panel).findByRole('button', { name: /Watch/ });
    await user.click(within(panel).getByRole('button', { name: /Watch/ }));
    expect(onWatchGame).toHaveBeenCalledWith('mp_link', 'pw');
  });
});
