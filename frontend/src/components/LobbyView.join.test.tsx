// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

describe('LobbyView joining with a code', () => {
  const idField = () => screen.getByLabelText('Game ID');

  it('ignores a blank Game ID', () => {
    const { props } = setup();
    openJoin();
    fireEvent.submit(idField().closest('form') as Element);
    expect(props.onJoinOrEnterGame).not.toHaveBeenCalled();
    expect(joinPanel()).toBeInTheDocument();
  });

  it('unlocks, joins with the trimmed id and passcode, then empties both', async () => {
    stubUnlock('mp_77');
    const { props, user } = setup();
    openJoin();
    await user.type(idField(), ' mp_77 ');
    await user.type(screen.getByLabelText('Passcode'), ' pw ');
    await user.click(screen.getByTestId('join-code-unlock'));
    await screen.findByTestId('private-nation-claims');
    await user.click(
      screen.getByText('Turkey', {
        selector: '[data-testid="private-nation-claims"] span',
      }),
    );
    await user.click(screen.getByTestId('join-code-claim'));
    expect(props.onJoinOrEnterGame).toHaveBeenCalledExactlyOnceWith(
      'mp_77',
      'TURKEY',
      'pw',
    );
    // Returns to the Games tab, and opening Join again shows both fields empty.
    expect(joinPanel()).not.toBeInTheDocument();
    openJoin();
    expect(idField()).toHaveValue('');
    expect(screen.getByLabelText('Passcode')).toHaveValue('');
    expect(screen.getByTestId('join-code-unlock')).toBeDisabled();
  });

  it('keeps what was typed and says why when joining fails', async () => {
    stubUnlock('mp_1');
    const onJoinOrEnterGame = vi
      .fn()
      .mockRejectedValueOnce(new Error('No such game'))
      .mockRejectedValueOnce(new Error(''));
    const { user } = setup({ onJoinOrEnterGame });
    openJoin();
    await user.type(idField(), 'mp_1');
    await user.click(screen.getByTestId('join-code-unlock'));
    await screen.findByTestId('join-code-claim');
    await user.click(screen.getByTestId('join-code-claim'));
    expect(screen.getByText('No such game')).toBeInTheDocument();
    expect(joinPanel()).toBeInTheDocument();
    expect(idField()).toHaveValue('mp_1');
    await user.click(screen.getByTestId('join-code-claim'));
    expect(
      screen.getByText(
        'Could not join campaign. Please verify Game ID and passcode.',
      ),
    ).toBeInTheDocument();
  });

  it('shows Joining while the join is out', async () => {
    stubUnlock('mp_1');
    let finish: () => void = () => {};
    const onJoinOrEnterGame = vi.fn(
      () => new Promise<void>((r) => (finish = r)),
    );
    const { user } = setup({ onJoinOrEnterGame });
    openJoin();
    await user.type(idField(), 'mp_1');
    await user.click(screen.getByTestId('join-code-unlock'));
    await screen.findByTestId('join-code-claim');
    await user.click(screen.getByTestId('join-code-claim'));
    expect(screen.getByRole('button', { name: 'Joining...' })).toBeDisabled();
    await act(async () => finish());
    expect(screen.queryByText('Joining...')).not.toBeInTheDocument();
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

  it('surfaces a host-ban 403 message on unlock while keeping wrong-passcode copy', async () => {
    const { browseFetch, browsePage } = await import('./lobby/lobby.testkit');
    const fallbackBrowse = browseFetch(() => browsePage([]));
    const unlockResponses = [
      {
        ok: false,
        status: 403,
        json: async () => ({
          detail: 'You have been banned from this match by the host.',
        }),
      },
      {
        ok: false,
        status: 403,
        json: async () => ({
          detail: 'Passcode required or incorrect for this private campaign.',
        }),
      },
    ];
    let unlockCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/unlock')) {
          const next = unlockResponses[unlockCalls];
          unlockCalls += 1;
          return next;
        }
        return fallbackBrowse();
      }),
    );
    const { user } = setup();
    openJoin();
    await user.type(idField(), 'mp_banned');
    await user.type(screen.getByLabelText('Passcode'), 'pw');
    await user.click(screen.getByTestId('join-code-unlock'));
    expect(
      await screen.findByText(
        'You have been banned from this match by the host.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByTestId('join-code-unlock'));
    expect(await screen.findByText('Incorrect passcode.')).toBeInTheDocument();
    expect(unlockCalls).toBe(2);
  });
});
