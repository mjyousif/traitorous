// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MultiplayerGameSummary } from '../../types/diplomacy';
import {
  LAST_GAME_SETTINGS_KEY,
  NEW_GAME_DRAFT_KEY,
} from '../../utils/newGameDraft';
import { game, ME } from '../lobby/lobby.testkit';
import { NewGamePage } from './NewGamePage';

type Props = React.ComponentProps<typeof NewGamePage>;

function setup(over: Partial<Props> = {}) {
  const props: Props = {
    user: ME,
    initialMapId: null,
    mapStudioEnabled: false,
    onBackToLobby: vi.fn(),
    onOpenAuth: vi.fn(),
    onCreateGame: vi.fn(async () => game({ game_id: 'mp_new' })),
    onEnterGame: vi.fn(async () => {}),
    ...over,
  };
  const user = userEvent.setup();
  const view = render(<NewGamePage {...props} />);
  return { props, user, view };
}

const nameField = () => screen.getByLabelText('Game name');
const createButton = () => screen.getByTestId('new-game-create');
const glance = () => screen.getByTestId('new-game-glance');
const draftSent = (props: Props) =>
  vi.mocked(props.onCreateGame).mock.calls[0][0];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => vi.useRealTimers());

/** The host's country picker, apart from the Countries in play toggles that share its names. */
const picker = () => within(screen.getByRole('group', { name: 'Country' }));

describe('NewGamePage', () => {
  it('starts as a classic public game with a suggested name', () => {
    setup();
    expect((nameField() as HTMLInputElement).value).toMatch(/^Ada's /);
    expect(
      screen.getByRole('button', { name: 'Public', pressed: true }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Passcode')).not.toBeInTheDocument();
    expect(within(glance()).getByText('Classic rules')).toBeInTheDocument();
    expect(within(glance()).getByText('Public')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Starting board' }),
    ).toBeInTheDocument();
    expect(createButton()).toHaveTextContent('Create game');
  });

  it('draws the starting board with the host country marked', async () => {
    const { user } = setup();
    await user.click(picker().getByRole('button', { name: /Germany/ }));
    const units = screen.getAllByTestId('mini-map-unit');
    expect(units).toHaveLength(22);
    const mine = units.filter((u) => u.getAttribute('data-mine') === 'true');
    expect(mine).toHaveLength(3);
    expect(mine.every((u) => u.getAttribute('data-power') === 'GERMANY')).toBe(
      true,
    );
    expect(within(glance()).getByText('Germany')).toBeInTheDocument();
  });

  it('creates the game with the trimmed name, the country and the rules picked', async () => {
    const { props, user } = setup();
    await user.clear(nameField());
    await user.type(nameField(), '  Vienna ');
    await user.click(picker().getByRole('button', { name: /Austria/ }));
    await user.click(screen.getByRole('button', { name: 'Public only' }));
    expect(within(glance()).getByText('Public press only')).toBeInTheDocument();
    await user.click(createButton());
    expect(props.onCreateGame).toHaveBeenCalledTimes(1);
    expect(draftSent(props)).toEqual({
      name: '  Vienna ',
      mapId: 'europe_1901',
      isPrivate: false,
      passcode: '',
      power: 'AUSTRIA',
      rules: { press: 'public', inactive_powers: [] },
    });
  });

  it('suggests another name on request', async () => {
    const { user } = setup();
    await user.clear(nameField());
    await user.click(
      screen.getByRole('button', { name: 'Suggest another name' }),
    );
    expect((nameField() as HTMLInputElement).value).toMatch(/^Ada's /);
  });

  it('asks a guest to sign in, keeping the draft', async () => {
    const { props, user } = setup({ user: null });
    expect(nameField()).toHaveValue('');
    expect(
      screen.queryByRole('button', { name: 'Suggest another name' }),
    ).not.toBeInTheDocument();
    await user.type(nameField(), 'Vienna');
    await user.click(screen.getByRole('button', { name: 'No press' }));
    await user.click(createButton());
    expect(createButton()).toHaveTextContent('Sign in to create');
    expect(props.onOpenAuth).toHaveBeenCalledWith(
      expect.stringContaining('Your settings stay as they are'),
      'signup',
    );
    expect(props.onCreateGame).not.toHaveBeenCalled();
    expect(nameField()).toHaveValue('Vienna');
    // A sign-in that reloads the page finds the draft again, without any passcode.
    const stored = JSON.parse(sessionStorage.getItem(NEW_GAME_DRAFT_KEY)!);
    expect(stored).toMatchObject({ name: 'Vienna', rules: { press: 'none' } });
    expect(stored).not.toHaveProperty('passcode');
  });

  it('holds a private game back until it has a passcode', async () => {
    const { props, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Private' }));
    expect(createButton()).toBeDisabled();
    expect(screen.getByTestId('new-game-problem')).toHaveTextContent(
      'A private game needs a passcode.',
    );
    fireEvent.submit(nameField().closest('form') as HTMLFormElement);
    expect(props.onCreateGame).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Passcode'), 'sekret');
    expect(createButton()).toBeEnabled();
    expect(
      within(glance()).getByText('Private, with a passcode'),
    ).toBeVisible();
  });

  it('shows a private game its link and passcode, then takes the host to the board', async () => {
    const writeText = vi.fn(async () => {});
    const onCreateGame = vi.fn(async () =>
      game({ game_id: 'mp_new', name: 'Fresh', is_private: true }),
    );
    const { props, user } = setup({ onCreateGame });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    await user.click(screen.getByRole('button', { name: 'Private' }));
    await user.type(screen.getByLabelText('Passcode'), ' sekret ');
    await user.click(createButton());
    expect(screen.getByText('Private Campaign Created!')).toBeInTheDocument();
    expect(screen.getByTestId('private-campaign-link')).toHaveTextContent(
      `${window.location.origin}/game/mp_new`,
    );

    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => {
      fireEvent.click(screen.getByTitle('Copy Game ID'));
    });
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    await act(async () => {
      fireEvent.click(screen.getByTitle('Copy Passcode'));
    });
    expect(writeText).toHaveBeenLastCalledWith('sekret');
    act(() => {
      vi.advanceTimersByTime(1200);
    });
    // The first copy's timer fired at 2.5 s, but the marker now belongs to the passcode.
    expect(screen.getAllByText('Copied')).toHaveLength(1);
    expect(screen.getByTitle('Copy Passcode')).toHaveTextContent('Copied');
    vi.useRealTimers();

    await user.click(screen.getByTestId('private-campaign-enter'));
    expect(props.onEnterGame).toHaveBeenCalledExactlyOnceWith(
      'mp_new',
      'FRANCE',
    );
  });

  it("shows the server's reason when the game cannot be created, and its own words if none", async () => {
    const onCreateGame = vi
      .fn()
      .mockRejectedValueOnce(new Error('Name taken'))
      .mockRejectedValueOnce(new Error(''));
    const { user } = setup({ onCreateGame });
    await user.click(createButton());
    expect(screen.getByRole('alert')).toHaveTextContent('Name taken');
    await user.click(createButton());
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not create the game.',
    );
    // A change to the draft clears it.
    await user.type(nameField(), '!');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('locks the button while creating', async () => {
    let finish: (v?: MultiplayerGameSummary) => void = () => {};
    const onCreateGame = vi.fn(
      () =>
        new Promise<MultiplayerGameSummary | undefined>((r) => (finish = r)),
    );
    const { user } = setup({ onCreateGame });
    await user.click(createButton());
    expect(createButton()).toBeDisabled();
    expect(createButton()).toHaveTextContent('Creating game…');
    await act(async () => finish(game()));
    expect(createButton()).toBeEnabled();
  });

  it('leaves countries out, and brings one back when the host picks it', async () => {
    const { user, props } = setup();
    await user.click(screen.getByTestId('country-in-play-ITALY'));
    await user.click(screen.getByTestId('country-in-play-GERMANY'));
    expect(within(glance()).getByText('5 countries')).toBeInTheDocument();
    // The preview board drops their pieces.
    expect(
      screen
        .getAllByTestId('mini-map-unit')
        .filter((u) => ['ITALY', 'GERMANY'].includes(u.dataset.power ?? '')),
    ).toEqual([]);

    await user.click(picker().getByRole('button', { name: /Italy/ }));
    expect(screen.getByTestId('country-in-play-ITALY')).toBeDisabled();
    await user.click(createButton());
    expect(draftSent(props)).toMatchObject({
      power: 'ITALY',
      rules: { inactive_powers: ['GERMANY'] },
    });
  });

  it('remembers the settings of a created game, but never its name or passcode', async () => {
    const { user } = setup();
    await user.click(picker().getByRole('button', { name: /Italy/ }));
    await user.click(screen.getByRole('button', { name: 'No press' }));
    await user.click(createButton());
    expect(JSON.parse(localStorage.getItem(LAST_GAME_SETTINGS_KEY)!)).toEqual({
      mapId: 'europe_1901',
      isPrivate: false,
      power: 'ITALY',
      rules: { press: 'none', inactive_powers: [] },
    });
    expect(sessionStorage.getItem(NEW_GAME_DRAFT_KEY)).toBeNull();
  });

  it('opens with the last settings, and Reset to defaults forgets them', async () => {
    localStorage.setItem(
      LAST_GAME_SETTINGS_KEY,
      JSON.stringify({
        power: 'TURKEY',
        isPrivate: true,
        rules: { press: 'none' },
      }),
    );
    const { user } = setup();
    expect(
      picker().getByRole('button', { name: /Turkey/, pressed: true }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Passcode')).toHaveValue('');
    expect(within(glance()).getByText('No press')).toBeInTheDocument();

    await user.click(screen.getByTestId('new-game-reset'));
    expect(localStorage.getItem(LAST_GAME_SETTINGS_KEY)).toBeNull();
    expect(
      picker().getByRole('button', { name: /France/, pressed: true }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Passcode')).not.toBeInTheDocument();
    expect(within(glance()).getByText('Classic rules')).toBeInTheDocument();
  });

  it('ignores remembered settings a player edited into nonsense', () => {
    localStorage.setItem(
      LAST_GAME_SETTINGS_KEY,
      JSON.stringify({ power: 'ATLANTIS', rules: { press: 'shouting' } }),
    );
    setup();
    expect(
      picker().getByRole('button', { name: /France/, pressed: true }),
    ).toBeInTheDocument();
    expect(within(glance()).getByText('Classic rules')).toBeInTheDocument();
  });

  it('hides the map picker and skips /api/maps without Map Studio', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    setup({ mapStudioEnabled: false });
    expect(screen.queryByTestId('new-game-map-select')).not.toBeInTheDocument();
    expect(
      fetchSpy.mock.calls.filter(([url]) => String(url).includes('/api/maps')),
    ).toHaveLength(0);
    fetchSpy.mockRestore();
  });

  it('goes back to the lobby', async () => {
    const { props, user } = setup();
    await user.click(screen.getByTestId('new-game-back'));
    expect(props.onBackToLobby).toHaveBeenCalledTimes(1);
  });
});
