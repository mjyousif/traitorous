import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { vi } from 'vitest';
import type { LobbyGameRow } from '../types/diplomacy';
import {
  type JoinMode,
  type LobbyHomeTab,
  LobbyNavTabs,
} from './header/LobbyNavTabs';
import { LobbyView } from './LobbyView';
import { browseFetch, browsePage, game, ME, seat } from './lobby/lobby.testkit';

export function stubMatchMedia(compact: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: compact,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
}

/** Answers the game browser's requests with these public rows; returns the fetch stub. */
export function stubBrowse(rows: LobbyGameRow[] = []) {
  const fetchMock = browseFetch(() => browsePage(rows));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** Call from `beforeEach` / `afterEach` of each LobbyView test file. */
export function resetLobbyEnv() {
  stubMatchMedia(false);
  stubBrowse();
}

export type Props = React.ComponentProps<typeof LobbyView>;

function LobbyHarness(props: Props) {
  const [tab, setTab] = useState<LobbyHomeTab>(props.activeTab ?? 'games');
  const [joinMode, setJoinMode] = useState<JoinMode>(
    props.joinMode ?? 'public',
  );
  return (
    <>
      <LobbyNavTabs
        activeTab={tab}
        showStudio={Boolean(props.onOpenStudio)}
        onSelectTab={(next) => {
          if (next === 'studio') {
            props.onOpenStudio?.();
            return;
          }
          if (next === 'host') {
            props.onHostGame?.();
            return;
          }
          if (next === 'profile' || next === 'stats') {
            return;
          }
          setTab(next);
        }}
      />
      <LobbyView
        {...props}
        activeTab={tab}
        onTabChange={setTab}
        joinMode={joinMode}
        onJoinModeChange={setJoinMode}
      />
    </>
  );
}

export function setup(over: Partial<Props> = {}) {
  const props: Props = {
    user: ME,
    authReady: true,
    games: [],
    loadingGames: false,
    myGamesLoaded: true,
    onRefreshGames: vi.fn(),
    onOpenAuth: vi.fn(),
    onWatchGame: vi.fn(async () => {}),
    onHostGame: vi.fn(),
    onJoinOrEnterGame: vi.fn(async () => {}),
    onOpenSurrenderModal: vi.fn(),
    ...over,
  };
  const user = userEvent.setup();
  const view = render(<LobbyHarness {...props} />);
  return {
    props,
    user,
    view: {
      ...view,
      rerender: (next: React.ReactElement<Props>) =>
        view.rerender(<LobbyHarness {...next.props} />),
    },
  };
}

const openJoinTab = () => {
  const joinBtn = screen.queryByTestId('btn-join-game');
  if (joinBtn) {
    fireEvent.click(joinBtn);
    return;
  }
  const gamesTab = screen.getByTestId('lobby-tab-games');
  fireEvent.mouseEnter(gamesTab.parentElement!);
  fireEvent.click(screen.getByTestId('lobby-games-menu-join'));
};

/** Opens /join -> Join Game by ID (private mode). */
export const openJoin = () => {
  openJoinTab();
  const privateBtn = screen.queryByTestId('join-mode-private');
  if (privateBtn) fireEvent.click(privateBtn);
};
/** Opens /join (public mode is default). */
export const openJoinPublic = () => {
  openJoinTab();
  const publicBtn = screen.queryByTestId('join-mode-public');
  if (publicBtn) fireEvent.click(publicBtn);
};
export const joinPanel = () => screen.queryByTestId('join-tab-panel');

export const OPEN = game({ game_id: 'mp_open', name: 'Open Table' });
export const MINE = game({
  game_id: 'mp_mine',
  name: 'My Table',
  has_passcode: true,
  participants: { AUSTRIA: seat('AUSTRIA', 'me') },
});
export const SANDBOX = game({
  game_id: 'sbx',
  name: 'Saved Study',
  is_sandbox: true,
  participants: { ITALY: seat('ITALY', 'me') },
});
/** The game browser's row for a game, once its page has loaded. */
export const browserRow = (gameId: string) =>
  screen.findByTestId(`browser-row-${gameId}`);
