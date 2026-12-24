// @vitest-environment jsdom
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LobbyView } from './LobbyView';
import {
  browserRow,
  MINE,
  OPEN,
  openJoinPublic,
  resetLobbyEnv,
  SANDBOX,
  setup,
  stubBrowse,
} from './LobbyView.testkit';
import { browseRow, game, seat } from './lobby/lobby.testkit';

beforeEach(resetLobbyEnv);
afterEach(() => vi.useRealTimers());

describe('LobbyView layout', () => {
  it('links the privacy policy from the footer', () => {
    setup();
    const link = screen.getByTestId('lobby-footer-privacy');
    expect(link).toHaveTextContent('Privacy Policy');
    expect(link).toHaveAttribute('href', '/privacy');
  });

  it('links the terms of service from the footer', () => {
    setup();
    const link = screen.getByTestId('lobby-footer-terms');
    expect(link).toHaveTextContent('Terms of Service');
    expect(link).toHaveAttribute('href', '/terms');
  });

  it('stacks the header, 3 empty-games panes, and footer in Games tab', () => {
    const { view } = setup();
    const lobbyRoot = view.container.children[1] as HTMLElement;
    expect(
      [...lobbyRoot.children].map(
        (c) => c.getAttribute('data-testid') ?? c.tagName,
      ),
    ).toEqual(['games-tab-panel']);
    expect(
      [...screen.getByTestId('games-tab-panel').children].map(
        (c) => c.getAttribute('data-testid') ?? c.tagName,
      ),
    ).toEqual(['games-tab-header', 'empty-games-panes', 'lobby-footer']);
    expect(screen.getByTestId('btn-join-game')).toBeInTheDocument();
    expect(screen.getByTestId('btn-host-game')).toBeInTheDocument();
    expect(screen.getByTestId('btn-new-sandbox')).toBeInTheDocument();
    // Multiplayer Lobbies and Join Private live under Join, not Games.
    expect(screen.queryByTestId('game-browser')).not.toBeInTheDocument();
    expect(screen.queryByTestId('join-with-code-card')).not.toBeInTheDocument();
  });

  it('opens the new game page from the Host Game pane', async () => {
    const { props, user } = setup();
    await user.click(screen.getByTestId('btn-host-game'));
    expect(props.onHostGame).toHaveBeenCalledTimes(1);
  });

  it('divides Games into Your Move and Waiting For Next Turn and moves sandboxes to Sandboxes tab', async () => {
    const WAITING_GAME = game({
      game_id: 'mp_wait',
      name: 'Waiting Table',
      status: 'active',
      participants: { FRANCE: seat('FRANCE', 'me') },
      finalized_powers: ['FRANCE'],
    });
    const { user, view } = setup({
      games: [OPEN, MINE, WAITING_GAME, SANDBOX],
    });
    const lobbyRoot = view.container.children[1] as HTMLElement;
    expect(
      [...lobbyRoot.children].map(
        (c) => c.getAttribute('data-testid') ?? c.tagName,
      ),
    ).toEqual(['games-tab-panel']);
    expect(
      [...screen.getByTestId('games-tab-panel').children].map(
        (c) => c.getAttribute('data-testid') ?? c.tagName,
      ),
    ).toEqual([
      'games-tab-header',
      'games-your-move-section',
      'games-waiting-section',
      'lobby-footer',
    ]);
    expect(
      within(screen.getByTestId('games-your-move-section')).getByTestId(
        'my-game-name',
      ),
    ).toHaveTextContent('My Table');
    expect(
      within(screen.getByTestId('games-waiting-section')).getByTestId(
        'my-game-name',
      ),
    ).toHaveTextContent('Waiting Table');
    expect(screen.queryByText('Saved Study')).toBeNull();

    await user.click(screen.getByTestId('lobby-tab-sandboxes'));
    expect(screen.getByTestId('sandboxes-tab-panel')).toBeInTheDocument();
    expect(
      screen.getAllByTestId('my-game-name').map((n) => n.textContent),
    ).toEqual(['Saved Study']);
  });

  it('shows public games under Join -> Public, my match in Games, and my sandbox in Sandboxes', async () => {
    stubBrowse([
      browseRow({ game_id: 'mp_open', name: 'Open Table' }),
      browseRow({ game_id: 'mp_mine', name: 'My Table' }),
    ]);
    const { user } = setup({ games: [OPEN, SANDBOX, MINE] });
    expect(screen.getByTestId('my-game-name')).toHaveTextContent('My Table');
    expect(screen.queryByTestId('game-browser')).toBeNull();

    openJoinPublic();
    expect(
      within(await screen.findByTestId('browser-list'))
        .getAllByRole('listitem')
        .filter((li) => li.dataset.testid?.startsWith('browser-row-'))
        .map((li) => li.dataset.testid),
    ).toEqual(['browser-row-mp_open', 'browser-row-mp_mine']);

    await user.click(screen.getByTestId('lobby-tab-sandboxes'));
    expect(
      screen.getAllByTestId('my-game-name').map((n) => n.textContent),
    ).toEqual(['Saved Study']);
  });

  it('keeps the 3 panes on Games tab for a player whose only game is a saved sandbox and opens Sandboxes from the Sandbox card', async () => {
    const onNewSandbox = vi.fn();
    const { user } = setup({ games: [SANDBOX], onNewSandbox });
    expect(screen.getByTestId('empty-games-panes')).toBeInTheDocument();
    expect(screen.queryByTestId('my-game-name')).toBeNull();

    await user.click(screen.getByTestId('btn-new-sandbox'));
    expect(onNewSandbox).not.toHaveBeenCalled();
    expect(screen.getByTestId('sandboxes-tab-panel')).toBeInTheDocument();
  });

  it('enters a Your Move card through the seat-claim path', async () => {
    const { props, user } = setup({ games: [MINE] });
    await user.click(screen.getByTestId('my-game-card'));
    expect(props.onJoinOrEnterGame).toHaveBeenCalledExactlyOnceWith(
      'mp_mine',
      'AUSTRIA',
    );
  });

  it('shows all Your Move games as uniform cards and hides Waiting For Next Turn when empty', () => {
    const SECOND_MOVE = game({
      game_id: 'mp_move2',
      name: 'Second Move Table',
      status: 'active',
      participants: { GERMANY: seat('GERMANY', 'me') },
    });
    setup({ games: [MINE, SECOND_MOVE] });
    expect(screen.queryByTestId('games-waiting-section')).toBeNull();
    expect(screen.queryByText('More Moves Needed')).toBeNull();
    const layout = screen.getByTestId('your-move-layout');
    expect(
      within(layout)
        .getAllByTestId('my-game-name')
        .map((n) => n.textContent),
    ).toEqual(['My Table', 'Second Move Table']);
  });

  it('uses Compact spacing for separate Your Move and Waiting lists', () => {
    const WAITING_GAME = game({
      game_id: 'mp_wait',
      name: 'Waiting Table',
      status: 'active',
      participants: { FRANCE: seat('FRANCE', 'me') },
      finalized_powers: ['FRANCE'],
    });
    setup({ games: [MINE, WAITING_GAME], uiSpacing: 'compact' });
    const allList = screen.getByTestId('all-games-list');
    expect(allList).toBeInTheDocument();
    expect(within(allList).getByText('My Table')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('waiting-games-list')).getByText(
        'Waiting Table',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Waiting For Next Turn' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('games-waiting-section')).toBeInTheDocument();
    expect(screen.queryByTestId('games-past-section')).toBeNull();

    expect(screen.queryByTestId('btn-view-all-games')).toBeNull();
  });

  it('shows cards in Normal display spacing', () => {
    setup({ games: [MINE] });
    expect(screen.getByTestId('your-move-layout')).toBeInTheDocument();
    expect(screen.queryByTestId('all-games-list')).toBeNull();
    expect(screen.queryByTestId('btn-view-all-games')).toBeNull();
  });

  it('shows a guest the landing page and no "my games" for them', () => {
    setup({ user: null, games: [MINE] });
    expect(screen.getByTestId('guest-landing')).toBeInTheDocument();
    expect(screen.queryByTestId('my-game-card')).toBeNull();
  });
});

describe('LobbyView refresh wiring', () => {
  it('refreshes the game browser when Refresh is clicked', async () => {
    const { props, user } = setup();
    openJoinPublic();
    await user.click(screen.getByRole('button', { name: /Refresh/ }));
    expect(props.onRefreshGames).toHaveBeenCalledTimes(1);
  });

  it('forwards the loading flag to Refresh', () => {
    setup({ loadingGames: true });
    openJoinPublic();
    expect(screen.getByRole('button', { name: /Refresh/ })).toBeDisabled();
  });
});

describe('LobbyView game browser', () => {
  it('lets a player spectate an active public game without joining', async () => {
    stubBrowse([
      browseRow({
        game_id: 'mp_open',
        name: 'Open Table',
        status: 'active',
        open_powers: [],
      }),
    ]);
    const { props, user } = setup({ games: [OPEN] });
    openJoinPublic();
    const row = await browserRow('mp_open');
    await user.click(row);
    const preview = screen.getByTestId('join-game-preview');
    expect(within(preview).getByTestId('preview-join-btn')).toBeDisabled();
    await user.click(within(preview).getByTestId('browser-row-watch'));
    expect(props.onWatchGame).toHaveBeenCalledWith('mp_open');
    expect(props.onOpenAuth).not.toHaveBeenCalled();
  });

  it('joins an open game at once and marks the seat while it goes', async () => {
    stubBrowse([browseRow({ game_id: 'mp_open', name: 'Open Table' })]);
    let finish: () => void = () => {};
    const onJoinOrEnterGame = vi.fn(
      () => new Promise<void>((r) => (finish = r)),
    );
    const { user } = setup({ games: [OPEN], onJoinOrEnterGame });
    openJoinPublic();
    const row = await browserRow('mp_open');
    await user.click(row);
    const preview = screen.getByTestId('join-game-preview');
    await user.click(within(preview).getByTestId('preview-join-btn'));
    await user.click(within(preview).getByRole('button', { name: /Turkey/ }));
    expect(onJoinOrEnterGame).toHaveBeenCalledExactlyOnceWith(
      'mp_open',
      'TURKEY',
    );
    expect(
      within(preview).getByRole('button', { name: /Turkey/ }),
    ).toBeDisabled();
    await act(async () => finish());
    expect(
      within(preview).getByRole('button', { name: /Turkey/ }),
    ).toBeEnabled();
  });

  it('offers Resume on a public game the player already holds a seat in', async () => {
    stubBrowse([browseRow({ game_id: 'mp_mine', name: 'My Table' })]);
    const { props, user } = setup({ games: [MINE] });
    openJoinPublic();
    const row = await browserRow('mp_mine');
    expect(within(row).getByTestId('seat-AUSTRIA')).toHaveAttribute(
      'data-seat',
      'mine',
    );
    await user.click(row);
    const preview = screen.getByTestId('join-game-preview');
    expect(within(preview).queryByTestId('preview-join-btn')).toBeNull();
    fireEvent.click(within(preview).getByRole('button', { name: /Resume/ }));
    expect(props.onJoinOrEnterGame).toHaveBeenCalledExactlyOnceWith(
      'mp_mine',
      'AUSTRIA',
    );
  });

  it('reloads the open page when the lobby list changes', async () => {
    const fetchMock = stubBrowse([browseRow()]);
    const { props, view } = setup({ games: [OPEN] });
    openJoinPublic();
    await browserRow('mp_open');
    const calls = fetchMock.mock.calls.length;
    view.rerender(<LobbyView {...props} games={[OPEN, MINE]} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(calls + 1));
  });
});

describe('LobbyView my games', () => {
  it('lets a player already seated in a private game back in without a passcode', async () => {
    const { props, user } = setup({ games: [MINE] });
    await user.click(screen.getByRole('button', { name: /Resume as Austria/ }));
    expect(props.onJoinOrEnterGame).toHaveBeenCalledExactlyOnceWith(
      'mp_mine',
      'AUSTRIA',
    );
    expect(
      screen.queryByText('Enter Campaign Passcode'),
    ).not.toBeInTheDocument();
  });

  it('sends a leave press to the surrender modal with its game', async () => {
    const { props, user } = setup({ games: [MINE] });
    await user.click(
      screen.getByRole('button', { name: 'More actions for My Table' }),
    );
    await user.click(screen.getByTestId('leave-campaign-btn'));
    expect(props.onOpenSurrenderModal).toHaveBeenCalledExactlyOnceWith(
      MINE,
      'AUSTRIA',
    );
  });
});
