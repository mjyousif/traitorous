// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { WaitingRoomActions } from '../../hooks/useWaitingRoom';
import type { MultiplayerGameSummary } from '../../types/diplomacy';
import { game, ME, seat } from '../lobby/lobby.testkit';
import { WaitingRoomView } from './WaitingRoomView';

// The chat has its own test; here it only matters who gets one.
vi.mock('./WaitingRoomChat', () => ({
  WaitingRoomChat: ({ power }: { power: string }) => (
    <div data-testid="waiting-room-chat">{power}</div>
  ),
}));

type Props = React.ComponentProps<typeof WaitingRoomView>;

const room = (over: Partial<MultiplayerGameSummary> = {}) =>
  game({
    status: 'pregame',
    created_by: 'Talleyrand',
    participants: { FRANCE: seat('FRANCE', ME.id, 'Ada') },
    host_power: 'FRANCE',
    // The server keeps `creator_id` only in the host's own copy.
    creator_id: ME.id,
    ...over,
  });

function setup(over: Partial<Props> = {}) {
  const actions: WaitingRoomActions = over.actions ?? {
    pending: null,
    bans: [],
    startGame: vi.fn(async () => true),
    leave: vi.fn(async () => {}),
    kickPlayer: vi.fn(async () => true),
    banPlayer: vi.fn(async () => true),
    unbanPlayer: vi.fn(async () => true),
  };
  const props: Props = {
    summary: room(),
    user: ME,
    passcode: null,
    onClaim: vi.fn(),
    onBackToLobby: vi.fn(),
    ...over,
    actions,
  };
  render(<WaitingRoomView {...props} />);
  return { props, actions, user: userEvent.setup() };
}

const startButton = () => screen.getByTestId('waiting-room-start');

describe('WaitingRoomView', () => {
  it("shows the game's pace once its board has loaded", () => {
    setup({
      timerSettings: {
        mode: 'long',
        vote_minutes: [15, 20, 30],
        movement_minutes: 2 * 1440,
        retreat_minutes: 1440,
        adjustment_minutes: 1440,
        vote_window_seconds: 60,
      },
    });
    expect(screen.getByTestId('waiting-room-pace')).toHaveTextContent(
      'Long-term',
    );
    expect(
      screen.getByTestId('waiting-room-pace').querySelector('[title]'),
    ).toHaveAttribute('title', expect.stringContaining('Orders 2 days'));
    expect(
      screen.getByTestId('waiting-room-pace').querySelector('[title]'),
    ).toHaveAttribute('title', expect.stringContaining('Orders 2 days'));
  });

  it('leaves the pace out until the board arrives', () => {
    setup();
    expect(screen.queryByTestId('waiting-room-pace')).toBeNull();
  });

  it('keeps Start locked while the host is alone, and says why', () => {
    setup();
    expect(startButton()).toBeDisabled();
    expect(screen.getByTestId('waiting-room-start-problem')).toHaveTextContent(
      'A game needs at least two players to start.',
    );
    expect(screen.getByTestId('waiting-room-count')).toHaveTextContent(
      '1 of 7',
    );
  });

  it('lets the host start once a second player sits down, and kick or ban them', async () => {
    const { actions, user } = setup({
      summary: room({
        participants: {
          FRANCE: seat('FRANCE', ME.id, 'Ada'),
          RUSSIA: seat('RUSSIA', '', 'Metternich'),
        },
      }),
    });
    expect(startButton()).toBeEnabled();
    await user.click(startButton());
    expect(actions.startGame).toHaveBeenCalled();
    await user.click(screen.getByTestId('waiting-room-kick-RUSSIA'));
    expect(actions.kickPlayer).toHaveBeenCalledWith('RUSSIA');
    await user.click(screen.getByTestId('waiting-room-ban-RUSSIA'));
    expect(actions.banPlayer).toHaveBeenCalledWith('RUSSIA');
    // The host's own seat has Leave, never Kick/Ban.
    expect(
      screen.queryByTestId('waiting-room-kick-FRANCE'),
    ).not.toBeInTheDocument();
  });

  it('shows banned players to the host and lets them unban', async () => {
    const { actions, user } = setup({
      actions: {
        pending: null,
        bans: [
          {
            user_id: 'u_banned',
            display_name: 'Metternich',
            reason: 'host_ban',
            banned_at: '2026-12-17T00:00:00Z',
          },
        ],
        startGame: vi.fn(async () => true),
        leave: vi.fn(async () => {}),
        kickPlayer: vi.fn(async () => true),
        banPlayer: vi.fn(async () => true),
        unbanPlayer: vi.fn(async () => true),
      },
    });
    expect(screen.getByTestId('waiting-room-bans')).toHaveTextContent(
      'Metternich',
    );
    await user.click(screen.getByTestId('unban-player-u_banned'));
    expect(actions.unbanPlayer).toHaveBeenCalledWith('u_banned');
  });

  it('waits on the full table when the host chose it', () => {
    setup({
      summary: room({
        rules: {
          press: 'full',
          start_unlock: 'full',
          inactive_powers: [],
          assignment: 'choose',
          starting_forces: 'standard',
          end_year: null,
        },
        participants: {
          FRANCE: seat('FRANCE', ME.id, 'Ada'),
          RUSSIA: seat('RUSSIA', '', 'Metternich'),
        },
      }),
    });
    expect(startButton()).toBeDisabled();
    expect(screen.getByTestId('waiting-room-start-problem')).toHaveTextContent(
      'This game starts once every country has a player (2 of 7).',
    );
  });

  it('shows another player who starts the game, with no Start or Remove', async () => {
    const { props, user } = setup({
      summary: room({
        participants: {
          FRANCE: seat('FRANCE', '', 'Talleyrand'),
          GERMANY: seat('GERMANY', ME.id, 'Ada'),
        },
        // Another player's copy names no host account.
        creator_id: null,
      }),
    });
    expect(screen.queryByTestId('waiting-room-start')).not.toBeInTheDocument();
    expect(screen.getByTestId('waiting-room-waiting')).toHaveTextContent(
      'Waiting for Talleyrand to start the game.',
    );
    expect(
      screen.queryByTestId('waiting-room-kick-FRANCE'),
    ).not.toBeInTheDocument();
    const host = screen.getByTestId('waiting-room-seat-FRANCE');
    expect(within(host).getByText('Host')).toBeInTheDocument();
    await user.click(screen.getByTestId('waiting-room-claim-ITALY'));
    expect(props.onClaim).toHaveBeenCalledWith('ITALY');
    expect(screen.getByTestId('waiting-room-claim-ITALY')).toHaveTextContent(
      'Switch',
    );
  });

  it('shows the passcode masked by default and reveals it on toggle', async () => {
    const { user } = setup({
      summary: room({ is_private: true }),
      passcode: 'secret-word',
    });
    expect(screen.getByTestId('waiting-room-passcode')).toHaveTextContent(
      '***********',
    );
    await user.click(screen.getByTestId('waiting-room-toggle-passcode'));
    expect(screen.getByTestId('waiting-room-passcode')).toHaveTextContent(
      'secret-word',
    );
    expect(screen.getByTestId('waiting-room-link')).not.toHaveTextContent(
      'secret-word',
    );
  });

  it("leaves through the player's own Leave button", async () => {
    const { actions, user } = setup();
    await user.click(screen.getByTestId('waiting-room-leave'));
    expect(actions.leave).toHaveBeenCalledWith('FRANCE');
  });

  it('gives the chat to seated players only', async () => {
    const { user } = setup();
    const toggle = screen.getByTestId('waiting-room-chat-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('waiting-room-chat')).toHaveTextContent('FRANCE');
  });

  it('has no chat for a visitor without a seat', () => {
    setup({
      summary: room({
        participants: { FRANCE: seat('FRANCE', '', 'Talleyrand') },
      }),
    });
    expect(
      screen.queryByTestId('waiting-room-chat-toggle'),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('waiting-room-chat')).not.toBeInTheDocument();
  });

  it('shows a draw as a pool: names in sign-up order, open places and Sign up', async () => {
    const pool = (over: Partial<MultiplayerGameSummary>) =>
      room({
        rules: {
          press: 'full',
          start_unlock: 'full',
          inactive_powers: ['AUSTRIA', 'ITALY', 'RUSSIA', 'TURKEY'],
          assignment: 'random',
          starting_forces: 'standard',
          end_year: null,
        },
        participants: {
          FRANCE: { ...seat('FRANCE', 'host', 'Talleyrand'), joined_at: '1' },
          ENGLAND: { ...seat('ENGLAND', 'b', 'Metternich'), joined_at: '2' },
        },
        ...over,
      });
    const { props, user } = setup({ summary: pool({}) });
    const players = screen.getAllByTestId('waiting-room-pool-player');
    expect(players.map((p) => p.textContent)).toEqual([
      expect.stringContaining('Talleyrand'),
      expect.stringContaining('Metternich'),
    ]);
    // A place in the pool is not a country: no flag or country name is shown.
    expect(screen.getByTestId('waiting-room-pool')).not.toHaveTextContent(
      'France',
    );
    expect(screen.getAllByTestId('waiting-room-pool-open')).toHaveLength(1);
    await user.click(screen.getByTestId('waiting-room-sign-up'));
    expect(props.onClaim).toHaveBeenCalledWith('GERMANY');
    expect(screen.getByTestId('waiting-room-count')).toHaveTextContent(
      '2 of 3 signed up',
    );
  });

  it('lets a host with no seat yet pick a country and start the game', async () => {
    const { props, user } = setup({
      summary: room({
        participants: {
          ITALY: seat('ITALY', 'u2', 'Bea'),
          GERMANY: seat('GERMANY', 'u3', 'Cy'),
        },
        host_power: null,
      }),
    });
    expect(startButton()).toBeEnabled();
    // Nobody to chat as yet.
    expect(screen.queryByTestId('waiting-room-chat')).toBeNull();
    await user.click(screen.getByTestId('waiting-room-claim-FRANCE'));
    expect(props.onClaim).toHaveBeenCalledWith('FRANCE');
  });
});
