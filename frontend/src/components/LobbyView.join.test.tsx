// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { joinPanel, openJoin, resetLobbyEnv, setup } from './LobbyView.testkit';

beforeEach(resetLobbyEnv);

describe('LobbyView joining with a code', () => {
  const idField = () => screen.getByLabelText('Game ID');

  it('asks a guest to sign in when joining from a private link', async () => {
    const { props } = setup({
      user: null,
      passcodeRequest: { gameId: 'mp_77' },
    });
    fireEvent.submit(idField().closest('form') as Element);
    expect(props.onOpenAuth).toHaveBeenCalledWith(
      'Sign in or create an account to join a campaign.',
      'signin',
    );
    expect(joinPanel()).not.toBeInTheDocument();
  });

  it('ignores a blank Game ID', () => {
    const { props } = setup();
    openJoin();
    fireEvent.submit(idField().closest('form') as Element);
    expect(props.onJoinOrEnterGame).not.toHaveBeenCalled();
    expect(joinPanel()).toBeInTheDocument();
  });

  it('joins with the trimmed id and passcode, then empties both', async () => {
    const { props, user } = setup();
    openJoin();
    await user.type(idField(), ' mp_77 ');
    await user.type(screen.getByLabelText('Lobby Passcode'), ' pw ');
    await user.click(
      screen.getByText('Turkey', {
        selector: '[data-testid="join-with-code-card"] span',
      }),
    );
    await user.click(
      screen.getByRole('button', { name: /Unlock & Claim Turkey/ }),
    );
    expect(props.onJoinOrEnterGame).toHaveBeenCalledExactlyOnceWith(
      'mp_77',
      'TURKEY',
      'pw',
    );
    // Returns to the Games tab, and opening Join again shows both fields empty.
    expect(joinPanel()).not.toBeInTheDocument();
    openJoin();
    expect(idField()).toHaveValue('');
    expect(screen.getByLabelText('Lobby Passcode')).toHaveValue('');
    expect(
      screen.getByRole('button', { name: /Unlock & Claim Turkey/ }),
    ).toBeDisabled();
  });

  it('keeps what was typed and says why when joining fails', async () => {
    const onJoinOrEnterGame = vi
      .fn()
      .mockRejectedValueOnce(new Error('No such game'))
      .mockRejectedValueOnce(new Error(''));
    const { user } = setup({ onJoinOrEnterGame });
    openJoin();
    await user.type(idField(), 'mp_1');
    await user.click(
      screen.getByRole('button', { name: /Unlock & Claim England/ }),
    );
    expect(screen.getByText('No such game')).toBeInTheDocument();
    expect(joinPanel()).toBeInTheDocument();
    expect(idField()).toHaveValue('mp_1');
    await user.click(
      screen.getByRole('button', { name: /Unlock & Claim England/ }),
    );
    expect(
      screen.getByText(
        'Could not join campaign. Please verify Game ID and passcode.',
      ),
    ).toBeInTheDocument();
  });

  it('shows Verifying while the join is out', async () => {
    let finish: () => void = () => {};
    const onJoinOrEnterGame = vi.fn(
      () => new Promise<void>((r) => (finish = r)),
    );
    const { user } = setup({ onJoinOrEnterGame });
    openJoin();
    await user.type(idField(), 'mp_1');
    await user.click(
      screen.getByRole('button', { name: /Unlock & Claim England/ }),
    );
    expect(
      screen.getByRole('button', { name: 'Verifying & Joining...' }),
    ).toBeDisabled();
    await act(async () => finish());
    expect(
      screen.queryByText('Verifying & Joining...'),
    ).not.toBeInTheDocument();
  });

  it('renders the Traitorous brand tagline and non-affiliation disclaimer in the footer', () => {
    setup();
    const footer = screen.getByTestId('lobby-footer');
    expect(footer).toHaveTextContent('Traitorous');
    expect(footer).toHaveTextContent(
      'Diplomacy is a registered trademark of Hasbro, Inc.',
    );
    expect(footer).toHaveTextContent(
      'Not affiliated with Hasbro, Inc. or Renegade Game Studios.',
    );
  });
});
