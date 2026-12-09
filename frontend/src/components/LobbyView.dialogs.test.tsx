// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LobbyView } from './LobbyView';
import { joinPanel, openJoin, resetLobbyEnv, setup } from './LobbyView.testkit';

beforeEach(resetLobbyEnv);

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
    const onJoinOrEnterGame = vi.fn().mockRejectedValue(new Error('No seat'));
    const { user } = setup({ onJoinOrEnterGame });
    openJoin();
    await user.type(screen.getByLabelText('Game ID'), 'mp_1');
    await user.click(
      screen.getByRole('button', { name: /Unlock & Claim England/ }),
    );
    expect(screen.getByTestId('join-code-error')).toBeInTheDocument();
    await user.click(screen.getByTestId('lobby-tab-games'));
    openJoin();
    expect(screen.queryByTestId('join-code-error')).not.toBeInTheDocument();
  });

  it('switches to Private on /join with the Game ID from a link, asking for the passcode', async () => {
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
    await user.click(within(panel).getByRole('button', { name: /Watch/ }));
    expect(onWatchGame).toHaveBeenCalledWith('mp_link', 'pw');
  });
});
