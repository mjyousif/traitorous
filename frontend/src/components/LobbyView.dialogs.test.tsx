// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LobbyView } from './LobbyView';
import {
  joinDialog,
  openJoin,
  resetLobbyEnv,
  setup,
} from './LobbyView.testkit';

beforeEach(resetLobbyEnv);

describe('LobbyView Join with code dialog', () => {
  it('opens Join with code in a dialog, with focus on its first field', () => {
    setup();
    expect(joinDialog()).not.toBeInTheDocument();
    openJoin();
    const join = screen.getByRole('dialog', { name: 'Join with code' });
    expect(within(join).getByTestId('join-with-code-card')).toBeVisible();
    expect(screen.getByLabelText('Game ID')).toHaveFocus();
  });

  it('closes on Escape and on a click outside, but not on a click inside', () => {
    setup();
    openJoin();
    fireEvent.click(screen.getByTestId('join-with-code-card'));
    expect(joinDialog()).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(joinDialog()).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(joinDialog()).not.toBeInTheDocument();

    openJoin();
    fireEvent.click(joinDialog() as HTMLElement);
    expect(joinDialog()).not.toBeInTheDocument();
  });

  it('keeps what was typed when the dialog is closed and opened again', async () => {
    const { user } = setup();
    openJoin();
    await user.type(screen.getByLabelText('Game ID'), 'mp_1');
    fireEvent.keyDown(window, { key: 'Escape' });
    openJoin();
    expect(screen.getByLabelText('Game ID')).toHaveValue('mp_1');
  });

  it('drops an old error when the dialog is opened again', async () => {
    const onJoinOrEnterGame = vi.fn().mockRejectedValue(new Error('No seat'));
    const { user } = setup({ onJoinOrEnterGame });
    openJoin();
    await user.type(screen.getByLabelText('Game ID'), 'mp_1');
    await user.click(
      screen.getByRole('button', { name: /Unlock & Claim England/ }),
    );
    expect(screen.getByTestId('join-code-error')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    openJoin();
    expect(screen.queryByTestId('join-code-error')).not.toBeInTheDocument();
  });

  it('opens Join with code with the Game ID from a link, asking for the passcode', async () => {
    const onPasscodeRequestShown = vi.fn();
    const onWatchGame = vi.fn(async () => {});
    const { user, view, props } = setup({
      passcodeRequest: { gameId: 'mp_link' },
      onPasscodeRequestShown,
      onWatchGame,
    });
    const join = screen.getByRole('dialog', { name: 'Join with code' });
    expect(within(join).getByLabelText('Game ID')).toHaveValue('mp_link');
    expect(within(join).getByLabelText(/Passcode/)).toHaveValue('');
    expect(onPasscodeRequestShown).toHaveBeenCalledTimes(1);
    view.rerender(<LobbyView {...props} passcodeRequest={null} />);

    await user.type(within(join).getByLabelText(/Passcode/), 'pw');
    await user.click(within(join).getByRole('button', { name: /Watch/ }));
    expect(onWatchGame).toHaveBeenCalledWith('mp_link', 'pw');
  });
});
