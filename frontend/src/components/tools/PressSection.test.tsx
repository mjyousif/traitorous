// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withTerritoryNames } from '../../data/provinceAbbreviations';
import { resetGameLinkCache } from '../../lib/gameLinkCache';
import { pressStore } from '../../lib/pressStore';
import { suggestionStore } from '../../lib/suggestionStore';
import type { Power, PressMessage, ProvinceInfo } from '../../types/diplomacy';
import { threadKey } from '../../utils/pressHelpers';
import { PressSection, type PressSectionProps } from './PressSection';
import { MobilePressSheet } from './press/MobilePressSheet';
import { formatPressTime } from './press/PressMessageList';

const authedFetch = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', () => ({ authedFetch }));

const msg = (
  seq: number,
  sender: Power | null,
  body: string,
  recipients: Power[] = [],
  extra: Partial<PressMessage> = {},
): PressMessage => ({
  id: `m${seq}`,
  seq,
  sender,
  anonymous: sender === null,
  recipients,
  body,
  sent_at: '2026-11-13T12:00:00+00:00',
  season: 'Spring',
  year: 1901,
  phase: 'Movement',
  orders: [],
  ...extra,
});

const PROVINCES = {
  BUR: { id: 'BUR', name: 'Burgundy' },
  BEL: { id: 'BEL', name: 'Belgium' },
} as unknown as Record<string, ProvinceInfo>;

const base = (extra: Partial<PressSectionProps> = {}): PressSectionProps => ({
  gameId: 'g1',
  power: 'FRANCE',
  surrendered: false,
  provinces: PROVINCES,
  units: [],
  turn: 'Spring 1901 Movement',
  suggestTurn: 'Spring 1901 Movement',
  onHighlightProvinces: vi.fn(),
  ...extra,
});

const fill = (messages: PressMessage[]) =>
  act(() => {
    pressStore.open('g1', 'FRANCE');
    pressStore.setFeed('g1', { power: 'FRANCE', messages });
  });

const bodies = () =>
  screen
    .queryAllByTestId('press-message')
    .map((m) => m.querySelector('p')?.textContent);
const authors = () =>
  screen.queryAllByTestId('press-author').map((a) => a.textContent);
const destination = () => screen.getByTestId('press-destination').textContent;
const tab = (key: string) => screen.getByTestId(`press-channel-${key}`);
/** Picks a country the way its letter button on the standings does. */
const tick = async (power: Power) =>
  act(() => pressStore.toggleRecipient(power));
const picked = () => pressStore.getState().recipients;
const lastPost = () => {
  const [url, init] = authedFetch.mock.calls[authedFetch.mock.calls.length - 1];
  return { url, body: JSON.parse(init.body) };
};

beforeEach(() => {
  localStorage.clear();
  pressStore.reset();
  resetGameLinkCache();
  suggestionStore.reset();
  authedFetch.mockReset();
  authedFetch.mockImplementation(async (_url: string, init: RequestInit) => ({
    ok: true,
    status: 200,
    json: async () => {
      const req = JSON.parse(String(init.body));
      return msg(99, req.power, req.body, req.recipients, {
        anonymous: req.anonymous,
      });
    },
  }));
});

describe('PressSection', () => {
  it('shows the public box first, with who wrote each message', () => {
    render(<PressSection {...base()} />);
    fill([
      msg(1, 'GERMANY', 'Peace in the west'),
      msg(2, null, 'Somebody lies'),
      msg(3, 'FRANCE', 'Agreed'),
      msg(4, 'GERMANY', 'For your eyes', ['FRANCE']),
    ]);
    expect(bodies()).toEqual(['Peace in the west', 'Somebody lies', 'Agreed']);
    expect(authors()).toEqual(['Germany', 'Anonymous', 'You']);
    expect(destination()).toBe('To everyone, in the public box.');
  });

  it('names the player on signed messages in public and private, never on anonymous ones', async () => {
    const participants = Object.fromEntries(
      [
        ['FRANCE', 'Alice'],
        ['GERMANY', 'Bob'],
      ].map(([power, display_name]) => [power, { power, display_name }]),
    ) as unknown as PressSectionProps['participants'];
    const names = () =>
      screen
        .queryAllByTestId('press-message')
        .map(
          (m) =>
            within(m).queryByTestId('press-player-name')?.textContent ?? null,
        );
    render(<PressSection {...base({ participants })} />);
    fill([
      msg(1, 'GERMANY', 'Peace in the west'),
      msg(2, null, 'Somebody lies'),
      msg(3, 'FRANCE', 'Agreed'),
      msg(4, 'ENGLAND', 'An empty seat'),
      msg(5, 'GERMANY', 'For your eyes', ['FRANCE']),
    ]);
    expect(names()).toEqual(['· Bob', null, null, '· former player']);
    await tick('GERMANY');
    expect(names()).toEqual(['· Bob']);
  });

  it('labels a former holder as former player for the replacement, signed or anonymous', async () => {
    const participants = {
      FRANCE: {
        user_id: 'u-new',
        display_name: 'Dave',
        power: 'FRANCE' as Power,
        joined_at: '2026-12-01T12:00:00+00:00',
      },
      GERMANY: {
        user_id: 'u-bob',
        display_name: 'Bob',
        power: 'GERMANY' as Power,
        joined_at: '2026-11-01T00:00:00+00:00',
      },
    };
    render(<PressSection {...base({ participants })} />);
    fill([
      msg(1, 'FRANCE', 'Old signed DM', ['GERMANY'], {
        seat_since: '2026-11-01T00:00:00+00:00',
      }),
      msg(2, 'FRANCE', 'Old anonymous DM', ['GERMANY'], {
        anonymous: true,
        seat_since: '2026-11-01T00:00:00+00:00',
      }),
      msg(3, 'FRANCE', 'New reply', ['GERMANY'], {
        seat_since: '2026-12-01T12:00:00+00:00',
      }),
    ]);
    await tick('GERMANY');
    const items = screen.getAllByTestId('press-message');
    expect(within(items[0]).getByTestId('press-author')).toHaveTextContent(
      'France',
    );
    expect(within(items[0]).getByTestId('press-player-name')).toHaveTextContent(
      '· former player',
    );
    expect(items[0]).not.toHaveAttribute('data-mine');

    expect(within(items[1]).getByTestId('press-author')).toHaveTextContent(
      'France',
    );
    expect(within(items[1]).getByTestId('press-player-name')).toHaveTextContent(
      '· former player',
    );
    expect(items[1]).toHaveTextContent('anonymously');
    expect(items[1]).not.toHaveAttribute('data-mine');

    expect(within(items[2]).getByTestId('press-author')).toHaveTextContent(
      'You',
    );
    expect(within(items[2]).queryByTestId('press-player-name')).toBeNull();
    expect(items[2]).toHaveAttribute('data-mine', 'true');
  });

  it('posts to the public box, signed, when nothing is ticked', async () => {
    render(<PressSection {...base()} />);
    fill([]);
    await userEvent.type(screen.getByTestId('press-input'), 'Hello Europe');
    await userEvent.click(screen.getByTestId('press-send'));
    expect(lastPost()).toEqual({
      url: '/api/press?game_id=g1',
      body: {
        power: 'FRANCE',
        recipients: [],
        anonymous: false,
        body: 'Hello Europe',
      },
    });
    await waitFor(() => expect(bodies()).toEqual(['Hello Europe']));
    expect(screen.getByTestId('press-input')).toHaveValue('');
  });

  it('sends on Enter, and Shift+Enter starts a new line instead', async () => {
    render(<PressSection {...base()} />);
    fill([]);
    const input = screen.getByTestId('press-input');
    await userEvent.type(input, 'one{Shift>}{Enter}{/Shift}two');
    expect(authedFetch).not.toHaveBeenCalled();
    await userEvent.type(input, '{Enter}');
    expect(lastPost().body.body).toBe('one\ntwo');
  });

  it('opens the thread of exactly the countries picked on the standings', async () => {
    render(<PressSection {...base()} />);
    fill([
      msg(1, 'GERMANY', 'Just us', ['FRANCE']),
      msg(2, 'ENGLAND', 'All three', ['FRANCE', 'GERMANY']),
    ]);
    await tick('GERMANY');
    expect(bodies()).toEqual(['Just us']);
    expect(destination()).toBe('Private to Germany.');
    expect(tab('FRANCE+GERMANY')).toHaveAttribute('data-active', 'true');

    await tick('ENGLAND');
    expect(bodies()).toEqual(['All three']);
    expect(tab(threadKey(['ENGLAND', 'FRANCE', 'GERMANY']))).toHaveAttribute(
      'data-active',
      'true',
    );

    await userEvent.type(screen.getByTestId('press-input'), 'Pact?{Enter}');
    expect(lastPost().body).toMatchObject({
      recipients: ['GERMANY', 'ENGLAND'],
      anonymous: false,
    });
  });

  it('picks the members of a thread opened from its chip', async () => {
    render(<PressSection {...base()} />);
    fill([msg(1, 'GERMANY', 'Just us', ['FRANCE'])]);
    await userEvent.click(tab('FRANCE+GERMANY'));
    expect(picked()).toEqual(['GERMANY']);
    expect(bodies()).toEqual(['Just us']);
    await userEvent.click(tab('public'));
    expect(picked()).toEqual([]);
  });

  it('posts anonymously in the group thread that is open', async () => {
    const group = threadKey(['ENGLAND', 'FRANCE', 'GERMANY']);
    render(<PressSection {...base()} />);
    // The server lists the whole thread while an anonymous author is hidden.
    fill([msg(1, null, 'Watch the Channel', ['ENGLAND', 'FRANCE', 'GERMANY'])]);
    await tick('GERMANY');
    await tick('ENGLAND');
    expect(tab(group)).toHaveAttribute('data-active', 'true');
    await userEvent.click(screen.getByTestId('press-anonymous'));
    // Still the same thread, now unsigned.
    expect(tab(group)).toHaveAttribute('data-active', 'true');
    expect(destination()).toBe(
      'Unsigned, to the thread with Germany, England.',
    );
    expect(bodies()).toEqual(['Watch the Channel']);

    await userEvent.type(screen.getByTestId('press-input'), 'Beware{Enter}');
    expect(lastPost().body).toMatchObject({
      recipients: ['GERMANY', 'ENGLAND'],
      anonymous: true,
    });
    await waitFor(() =>
      expect(bodies()).toEqual(['Watch the Channel', 'Beware']),
    );
    // The player's own message is signed for them only.
    expect(authors()).toEqual(['Anonymous', 'You']);
    const own = screen.getAllByTestId('press-message')[1];
    expect(within(own).getByText('anonymously')).toBeInTheDocument();
    expect(screen.queryByTestId('press-channel-notes')).toBeNull();
  });

  it('sends an anonymous one-to-one message as a one-way backchannel', async () => {
    render(<PressSection {...base()} />);
    fill([]);
    await userEvent.click(screen.getByTestId('press-anonymous'));
    await tick('GERMANY');
    const mask = screen.getByTestId('press-anonymous');
    expect(mask).toBeEnabled();
    expect(mask).toHaveAttribute('aria-pressed', 'true');
    expect(destination()).toBe('Unsigned, to Germany (one-way backchannel).');
    await userEvent.type(screen.getByTestId('press-input'), 'Watch out{Enter}');
    expect(lastPost().body).toMatchObject({
      recipients: ['GERMANY'],
      anonymous: true,
    });
    await waitFor(() => expect(bodies()).toEqual(['Watch out']));
    const own = screen.getByTestId('press-message');
    expect(within(own).getByText('anonymously')).toBeInTheDocument();
  });

  it('shows incoming anonymous DMs in the Backchannel inbox with sending disabled', async () => {
    render(<PressSection {...base()} />);
    fill([msg(1, null, 'Watch the Channel', ['FRANCE'])]);
    const backchannelTab = tab('backchannel');
    expect(backchannelTab).toHaveTextContent('Backchannel');
    await userEvent.click(backchannelTab);
    expect(screen.queryByTestId('press-channel-caption')).toBeNull();
    expect(bodies()).toEqual(['Watch the Channel']);
    expect(authors()).toEqual(['Anonymous']);
    expect(screen.getByTestId('press-input')).toBeDisabled();
    expect(screen.getByTestId('press-send')).toBeDisabled();
    expect(destination()).toBe(
      'Select a power in Diplomatic Standing to send an anonymous message.',
    );
  });

  it('says where a message goes only when something stops it being sent', async () => {
    render(<PressSection {...base()} />);
    fill([]);
    expect(screen.getByText('No messages yet.')).toBeInTheDocument();
    const line = screen.getByTestId('press-destination');
    // Read out with the field, but not drawn.
    expect(line).toHaveAttribute('data-quiet', 'true');
    expect(screen.getByTestId('press-input')).toHaveAccessibleDescription(
      'To everyone, in the public box.',
    );
    // Paste, not type: 1001 keystrokes time out on a slow runner, and the
    // abandoned typing then leaks into the next test's field.
    await userEvent.click(screen.getByTestId('press-input'));
    await userEvent.paste('x'.repeat(1001));
    expect(line).not.toHaveAttribute('data-quiet');
  });

  it('marks the field while writing anonymously', async () => {
    render(<PressSection {...base()} />);
    fill([]);
    await userEvent.click(screen.getByTestId('press-anonymous'));
    expect(screen.getByTestId('press-input')).toHaveAttribute(
      'placeholder',
      'Write anonymously…',
    );
  });

  it('posts anonymously to the public box when nobody is ticked', async () => {
    render(<PressSection {...base()} />);
    fill([]);
    await userEvent.click(screen.getByTestId('press-anonymous'));
    expect(tab('public')).toHaveAttribute('data-active', 'true');
    expect(destination()).toBe('To everyone, unsigned.');
    await userEvent.type(screen.getByTestId('press-input'), 'Rumor{Enter}');
    expect(lastPost().body).toMatchObject({ recipients: [], anonymous: true });
  });

  it('renders without a collapse toggle so Press stays open', async () => {
    render(<PressSection {...base()} />);
    fill([]);
    expect(screen.queryByTestId('sidebar-section-toggle')).toBeNull();
    await tick('GERMANY');
    expect(destination()).toBe('Private to Germany.');
  });

  it('counts unread per conversation and clears it when the conversation is opened', async () => {
    render(<PressSection {...base()} />);
    fill([
      msg(1, 'GERMANY', 'Public'),
      msg(2, 'GERMANY', 'Private one', ['FRANCE']),
      msg(3, 'GERMANY', 'Private two', ['FRANCE']),
    ]);
    // The public box is on screen, so it is read at once.
    expect(within(tab('public')).queryByTestId('press-unread')).toBeNull();
    expect(
      within(tab('FRANCE+GERMANY')).getByTestId('press-unread'),
    ).toHaveTextContent('2');
    expect(screen.getByTestId('press-unread-total')).toHaveTextContent('2');

    await userEvent.click(tab('FRANCE+GERMANY'));
    expect(screen.queryByTestId('press-unread-total')).toBeNull();
    expect(pressStore.getState().lastRead).toEqual({
      public: 1,
      'FRANCE+GERMANY': 3,
    });
  });

  it('marks nothing read while it cannot be seen', () => {
    render(<PressSection {...base({ visible: false })} />);
    fill([msg(1, 'GERMANY', 'Public')]);
    expect(screen.getByTestId('press-unread-total')).toHaveTextContent('1');
    expect(pressStore.getState().lastRead).toEqual({});
  });

  it('links provinces to the map', async () => {
    const onHighlightProvinces = vi.fn();
    const onProvincePicked = vi.fn();
    render(
      <PressSection {...base({ onHighlightProvinces, onProvincePicked })} />,
    );
    fill([msg(1, 'GERMANY', 'Support me into BEL, not burgundy')]);
    const links = screen.getAllByTestId('press-province-link');
    expect(links.map((l) => l.getAttribute('data-province'))).toEqual([
      'BEL',
      'BUR',
    ]);
    expect(links.map((l) => l.textContent)).toEqual(['BEL', 'burgundy']);
    await userEvent.click(links[0]);
    expect(onHighlightProvinces).toHaveBeenLastCalledWith(['BEL']);
    expect(onProvincePicked).toHaveBeenCalledTimes(1);
  });

  it('shows every linked province as an abbreviation when the reader chose them', () => {
    render(
      <PressSection
        {...base({ provinces: withTerritoryNames(PROVINCES, 'abbreviated') })}
      />,
    );
    fill([msg(1, 'GERMANY', 'Support me into BEL, not burgundy')]);
    const links = screen.getAllByTestId('press-province-link');
    expect(links.map((l) => l.textContent)).toEqual(['BEL', 'BUR']);
  });

  it("shows the server's reason when a message is refused, and keeps the draft", async () => {
    authedFetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      json: async () => ({
        detail: 'You are sending messages too quickly. Wait a moment.',
      }),
    });
    render(<PressSection {...base()} />);
    fill([]);
    await userEvent.type(screen.getByTestId('press-input'), 'Spam{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('too quickly');
    expect(screen.getByTestId('press-input')).toHaveValue('Spam');
  });

  it('shows the moderation error in chat when a message is flagged as harmful', async () => {
    let rejectPending!: (value: unknown) => void;
    authedFetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          rejectPending = resolve;
        }),
    );
    render(<PressSection {...base()} />);
    fill([]);
    await userEvent.type(screen.getByTestId('press-input'), 'Harmful{Enter}');

    // Optimistically shown with censored text right away and no timestamp until confirmed.
    const pending = await screen.findByTestId('press-message-pending');
    expect(pending).toHaveTextContent('Harmful');
    expect(pending.querySelector('time')).toBeNull();
    expect(screen.getByTestId('press-input')).toHaveValue('');

    rejectPending({
      ok: false,
      status: 422,
      json: async () => ({
        detail:
          'Your message was flagged by moderation as harmful (harassment) and cannot be sent.',
      }),
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'flagged by moderation as harmful (harassment)',
    );
    expect(screen.queryByTestId('press-message-pending')).toBeNull();
    expect(screen.getByTestId('press-input')).toHaveValue('Harmful');
  });

  it('hides the pending bubble immediately if WebSocket delivers the message before HTTP resolves', async () => {
    let resolvePost!: (value: unknown) => void;
    authedFetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePost = resolve;
        }),
    );
    render(<PressSection {...base()} />);
    fill([]);
    await userEvent.type(
      screen.getByTestId('press-input'),
      'Hold Paris{Enter}',
    );

    expect(await screen.findByTestId('press-message-pending')).toBeTruthy();

    // Simulate WebSocket broadcast arriving before POST /api/press resolves.
    const liveMsg = msg(1, 'FRANCE', 'Hold Paris', [], {
      sent_at: new Date().toISOString(),
    });
    act(() => {
      pressStore.addMessages('g1', 'FRANCE', [liveMsg]);
    });

    expect(screen.queryByTestId('press-message-pending')).toBeNull();
    expect(screen.getAllByTestId('press-message')).toHaveLength(1);

    resolvePost({
      ok: true,
      json: async () => liveMsg,
    });
    await waitFor(() =>
      expect(screen.getAllByTestId('press-message')).toHaveLength(1),
    );
  });

  it('rejects URLs before adding a pending bubble or calling the server', async () => {
    render(<PressSection {...base()} />);
    fill([]);
    const callsBefore = authedFetch.mock.calls.length;
    await userEvent.type(
      screen.getByTestId('press-input'),
      'Check https://example.com{Enter}',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Links and URLs are not allowed in press messages.',
    );
    expect(screen.queryByTestId('press-message-pending')).toBeNull();
    expect(screen.getByTestId('press-input')).toHaveValue(
      'Check https://example.com',
    );
    expect(authedFetch.mock.calls.length).toBe(callsBefore);
  });

  it('allows traitoro.us game links and richly formats them with the game name', async () => {
    authedFetch.mockImplementation(async (path: string) => {
      if (path.endsWith('/games/mp_abc123')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            game_id: 'mp_abc123',
            name: 'European Showdown',
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({}),
      };
    });
    render(<PressSection {...base()} />);
    fill([msg(1, 'GERMANY', 'Join https://traitoro.us/game/mp_abc123')]);
    const link = await screen.findByTestId('press-game-link');
    expect(link).toHaveAttribute('href', '/game/mp_abc123');
    await waitFor(() => expect(link).toHaveTextContent('European Showdown'));
  });

  it('keeps press visibility, anonymity, and private threads unchanged after game over', async () => {
    render(<PressSection {...base()} />);
    fill([
      msg(1, 'GERMANY', 'Split Belgium?', ['FRANCE']),
      msg(2, null, 'Mystery note', ['FRANCE', 'GERMANY'], {
        anonymous: true,
      }),
    ]);
    expect(screen.getByTestId('press-anonymous')).toBeEnabled();
    expect(screen.getByTestId('press-input')).toBeEnabled();

    await userEvent.click(tab(threadKey(['FRANCE', 'GERMANY'])));
    expect(bodies()).toEqual(['Split Belgium?', 'Mystery note']);
    expect(screen.queryByTestId('press-channel-caption')).toBeNull();
    expect(screen.getByTestId('press-input')).toBeEnabled();
    expect(authors()).toEqual(['Germany', 'Anonymous']);
  });

  it('uses only the country name as the hover title on private thread flag tabs (#317)', () => {
    render(<PressSection {...base({ power: 'FRANCE' })} />);
    fill([msg(1, 'ITALY', 'Ciao', ['FRANCE', 'ITALY'])]);
    const italyTab = tab(threadKey(['FRANCE', 'ITALY']));
    expect(italyTab).toHaveAttribute('title', 'Italy');
  });
});

describe('PressSection: move suggestions', () => {
  const lamp = () => screen.queryByTestId('press-suggest');
  const order = {
    unit_id: 'GER_A_MUN',
    power: 'GERMANY' as Power,
    unit_type: 'A' as const,
    origin: 'MUN',
    order_type: 'MOVE' as const,
    target: 'BUR',
    via_convoy: false,
    is_explicit: true,
  };

  it('offers the lamp in public press, signed threads, and 1-to-1 backchannels, but not anonymous group threads', async () => {
    const { rerender } = render(<PressSection {...base()} />);
    fill([]);
    // Public box (signed and anonymous) offers the lamp.
    expect(lamp()).not.toBeNull();
    await userEvent.click(screen.getByTestId('press-anonymous'));
    expect(lamp()).not.toBeNull();
    await userEvent.click(screen.getByTestId('press-anonymous'));

    // 1-to-1 thread (signed and anonymous backchannel) offers the lamp.
    await tick('GERMANY');
    expect(lamp()).not.toBeNull();
    await userEvent.click(screen.getByTestId('press-anonymous'));
    expect(lamp()).not.toBeNull();
    await userEvent.click(screen.getByTestId('press-anonymous'));

    // Group thread: signed offers the lamp, anonymous hides it.
    await tick('ENGLAND');
    expect(lamp()).not.toBeNull();
    await userEvent.click(screen.getByTestId('press-anonymous'));
    expect(lamp()).toBeNull();
    await userEvent.click(screen.getByTestId('press-anonymous'));
    rerender(<PressSection {...base({ suggestTurn: null })} />);
    expect(lamp()).toBeNull();
  });

  it('posts an anonymous public suggestion without discarding on public channel', async () => {
    render(<PressSection {...base()} />);
    fill([]);
    await userEvent.click(screen.getByTestId('press-anonymous'));
    await userEvent.click(screen.getByTestId('press-suggest'));
    expect(suggestionStore.getState().draft).toMatchObject({
      members: [],
      turn: 'Spring 1901 Movement',
      anonymous: true,
    });
    act(() => suggestionStore.stageOrder(order));
    await userEvent.click(screen.getByTestId('press-send'));
    expect(lastPost().body).toEqual({
      power: 'FRANCE',
      recipients: [],
      anonymous: true,
      body: '',
      orders: [order],
    });
  });

  it('starts a draft for the thread, and sends its orders with a message that needs no text', async () => {
    const onProvincePicked = vi.fn();
    render(<PressSection {...base({ onProvincePicked })} />);
    fill([]);
    await tick('GERMANY');
    await userEvent.click(screen.getByTestId('press-suggest'));
    expect(suggestionStore.getState().draft).toMatchObject({
      members: ['GERMANY'],
      turn: 'Spring 1901 Movement',
    });
    // The phone closes its drawer to show the map.
    expect(onProvincePicked).toHaveBeenCalled();
    // The draft lives in the right sidebar, not below the chat window.
    expect(screen.queryByTestId('press-suggestion-draft')).toBeNull();
    expect(screen.getByTestId('press-suggest')).toHaveAttribute(
      'data-active',
      'true',
    );
    // The mask is put away: a suggestion is always signed.
    expect(screen.queryByTestId('press-anonymous')).toBeNull();
    expect(screen.getByTestId('press-send')).toBeDisabled();

    act(() => suggestionStore.stageOrder(order));
    await userEvent.click(screen.getByTestId('press-send'));
    expect(lastPost().body).toEqual({
      power: 'FRANCE',
      recipients: ['GERMANY'],
      anonymous: false,
      body: '',
      orders: [order],
    });
    await waitFor(() => expect(suggestionStore.getState().draft).toBeNull());
  });

  it('does not send an order that is not finished', async () => {
    render(<PressSection {...base()} />);
    fill([]);
    await tick('GERMANY');
    await userEvent.click(screen.getByTestId('press-suggest'));
    act(() => suggestionStore.stageOrder({ ...order, target: null }));
    await userEvent.type(screen.getByTestId('press-input'), 'Hello');
    expect(screen.getByTestId('press-send')).toBeDisabled();
    act(() => suggestionStore.removeOrder('GER_A_MUN'));
    expect(screen.getByTestId('press-send')).toBeEnabled();
  });

  it('discards the draft when other countries are picked, so it reaches nobody else', async () => {
    render(<PressSection {...base()} />);
    fill([]);
    await tick('GERMANY');
    await userEvent.click(screen.getByTestId('press-suggest'));
    act(() => suggestionStore.stageOrder(order));
    await tick('ENGLAND');
    await waitFor(() => expect(suggestionStore.getState().draft).toBeNull());
    expect(screen.queryByTestId('press-suggestion-draft')).toBeNull();
  });
});

describe('PressSection sheet and MobilePressSheet', () => {
  it('renders inline recipient chips without a collapsible header when variant="sheet"', async () => {
    render(
      <PressSection
        {...base({
          variant: 'sheet',
          participants: {
            FRANCE: {
              user_id: 'u1',
              display_name: 'France',
              power: 'FRANCE',
              joined_at: '2026-11-01T00:00:00Z',
            },
            GERMANY: {
              user_id: 'u2',
              display_name: 'Germany',
              power: 'GERMANY',
              joined_at: '2026-11-01T00:00:00Z',
            },
          },
        })}
      />,
    );
    fill([msg(1, 'GERMANY', 'DM one', ['FRANCE'])]);

    expect(screen.queryByTestId('sidebar-section-toggle')).toBeNull();
    expect(screen.getByTestId('press-section')).toHaveAttribute(
      'data-press-sheet',
      'true',
    );
    const bar = screen.getByTestId('press-recipient-bar');
    expect(bar).toBeInTheDocument();
    expect(within(bar).getByTestId('press-recipient-ITALY')).toBeDisabled();
    const germanyChip = within(bar).getByTestId('press-recipient-GERMANY');
    expect(
      within(germanyChip).getByTestId('press-pick-unread'),
    ).toHaveTextContent('1');

    await userEvent.click(germanyChip);
    expect(destination()).toBe('Private to Germany.');
    await userEvent.click(within(bar).getByTestId('press-recipient-public'));
    expect(destination()).toBe('To everyone, in the public box.');
  });

  it('keeps MobilePressSheet inert and unread while closed, and focuses + reads when open', async () => {
    const onClose = vi.fn();
    const onHighlightProvinces = vi.fn();
    const { rerender } = render(
      <MobilePressSheet
        open={false}
        onClose={onClose}
        press={base({ onHighlightProvinces })}
      />,
    );
    fill([msg(1, 'GERMANY', 'Hold BUR')]);

    const layer = screen.getByTestId('mobile-press-sheet');
    expect(layer).toHaveAttribute('inert');
    expect(pressStore.getState().lastRead).toEqual({});

    rerender(
      <MobilePressSheet
        open={true}
        onClose={onClose}
        press={base({ onHighlightProvinces })}
      />,
    );
    expect(layer).not.toHaveAttribute('inert');
    expect(screen.getByTestId('press-sheet-close-btn')).toHaveFocus();
    await waitFor(() =>
      expect(pressStore.getState().lastRead).toEqual({ public: 1 }),
    );

    await userEvent.click(screen.getByTestId('press-province-link'));
    expect(onHighlightProvinces).toHaveBeenCalledWith(['BUR']);
    expect(onClose).toHaveBeenCalledTimes(1);

    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('PressSection while watching', () => {
  it('shows the public box alone, read-only', () => {
    act(() => {
      pressStore.open('g1', null);
      pressStore.setFeed('g1', {
        power: null,
        messages: [msg(1, 'GERMANY', 'Hello all'), msg(2, null, 'Who?')],
      });
    });
    render(<PressSection {...base({ power: null })} />);
    expect(bodies()).toEqual(['Hello all', 'Who?']);
    expect(screen.getByTestId('press-section')).toHaveAttribute(
      'data-spectating',
      'true',
    );
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(destination()).toMatch(/only the players can send press/);
    expect(pressStore.getState().lastRead).toEqual({ public: 2 });
  });

  it('lets a spectator view public order suggestions on the map without adopting', async () => {
    const suggestionOrder = {
      unit_id: 'GER_A_MUN',
      power: 'GERMANY' as Power,
      unit_type: 'A' as const,
      origin: 'MUN',
      order_type: 'MOVE' as const,
      target: 'BUR',
      via_convoy: false,
      is_explicit: true,
    };
    const publicSuggestion = msg(1, 'GERMANY', 'Try this', [], {
      orders: [suggestionOrder],
    });
    act(() => {
      pressStore.open('g1', null);
      pressStore.setFeed('g1', {
        power: null,
        messages: [publicSuggestion],
      });
    });
    render(<PressSection {...base({ power: null })} />);
    expect(screen.getByTestId('press-suggestion')).toBeInTheDocument();
    expect(screen.queryByTestId('suggestion-use')).toBeNull();
    await userEvent.click(screen.getByTestId('press-suggestion'));
    expect(suggestionStore.getState().viewing).toEqual(publicSuggestion);
  });

  it('shows a clickable reply connector on counter-suggestions in chat', async () => {
    const origOrder = {
      unit_id: 'GER_A_MUN',
      power: 'GERMANY' as Power,
      unit_type: 'A' as const,
      origin: 'MUN',
      order_type: 'MOVE' as const,
      target: 'BUR',
      via_convoy: false,
      is_explicit: true,
    };
    const origMsg = msg(1, 'GERMANY', '', ['FRANCE'], {
      orders: [origOrder],
    });
    const counterMsg = msg(2, 'FRANCE', '', ['GERMANY'], {
      orders: [{ ...origOrder, target: 'RUH' }],
      reply_to_id: origMsg.id,
    });

    render(<PressSection {...base()} />);
    fill([origMsg, counterMsg]);
    await tick('GERMANY');

    const replyLink = screen.getByTestId('press-reply-link');
    expect(replyLink).toHaveTextContent(
      "Counter-suggestion to Germany's orders",
    );

    await userEvent.click(replyLink);
    const highlighted = screen
      .getAllByTestId('press-suggestion')[0]
      .closest('[data-reply-highlight]');
    expect(highlighted).toHaveAttribute('data-reply-highlight', 'true');
  });

  it('formats message timestamps with date and time, including year when different', () => {
    const now = new Date('2026-12-15T12:00:00');
    const sameYearIso = '2026-11-13T19:14:00';
    const priorYearIso = '2025-11-13T09:05:00';
    const expectedSameYear = `${new Date(sameYearIso).toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
    })}, ${new Date(sameYearIso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
    const expectedPriorYear = `${new Date(priorYearIso).toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })}, ${new Date(priorYearIso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    expect(formatPressTime(sameYearIso, now)).toBe(expectedSameYear);
    expect(formatPressTime(priorYearIso, now)).toBe(expectedPriorYear);
    expect(formatPressTime('not-a-date', now)).toBe('');

    render(<PressSection {...base()} />);
    fill([msg(1, 'GERMANY', 'Dated dispatch', [], { sent_at: sameYearIso })]);
    const article = screen.getByTestId('press-message');
    const timeEl = article.querySelector('time');
    expect(timeEl).not.toBeNull();
    expect(timeEl).toHaveAttribute('dateTime', sameYearIso);
    expect(timeEl).toHaveTextContent(formatPressTime(sameYearIso));
  });
});

describe('PressSection: cross-game isolation and failed suggestion sends (#870)', () => {
  const order = {
    unit_id: 'GER_A_MUN',
    power: 'GERMANY' as Power,
    unit_type: 'A' as const,
    origin: 'MUN',
    order_type: 'MOVE' as const,
    target: 'BUR',
    via_convoy: false,
    is_explicit: true,
  };
  const order2 = {
    unit_id: 'FRA_A_PAR',
    power: 'FRANCE' as Power,
    unit_type: 'A' as const,
    origin: 'PAR',
    order_type: 'MOVE' as const,
    target: 'PIC',
    via_convoy: false,
    is_explicit: true,
  };

  it('resets draft text, anonymous toggle, error, and pending sends when gameId changes', async () => {
    let resolvePending!: (value: unknown) => void;
    authedFetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePending = resolve;
        }),
    );

    const { rerender } = render(
      <PressSection {...base({ gameId: 'g1', power: 'FRANCE' })} />,
    );
    fill([]);

    // Send a message that stays in flight on g1.
    await userEvent.type(
      screen.getByTestId('press-input'),
      'In-flight g1{Enter}',
    );
    expect(
      await screen.findByTestId('press-message-pending'),
    ).toHaveTextContent('In-flight g1');

    // Type a sensitive draft and toggle Anonymous ON in g1.
    await userEvent.click(screen.getByTestId('press-anonymous'));
    await userEvent.type(screen.getByTestId('press-input'), 'Secret g1 draft');
    expect(screen.getByTestId('press-anonymous')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('press-input')).toHaveValue('Secret g1 draft');

    // Switch directly to g2 (same power, same public channel).
    act(() => {
      pressStore.open('g2', 'FRANCE');
      pressStore.setFeed('g2', { power: 'FRANCE', messages: [] });
    });
    rerender(<PressSection {...base({ gameId: 'g2', power: 'FRANCE' })} />);

    expect(screen.getByTestId('press-input')).toHaveValue('');
    expect(screen.getByTestId('press-anonymous')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.queryByTestId('press-message-pending')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();

    // Clean up the pending promise from g1.
    resolvePending({
      ok: true,
      status: 200,
      json: async () => msg(1, 'FRANCE', 'In-flight g1'),
    });
  });

  it('resets draft text and anonymous toggle in MobilePressSheet when gameId changes', async () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <MobilePressSheet
        open={true}
        onClose={onClose}
        press={base({ gameId: 'g1', power: 'FRANCE' })}
      />,
    );
    fill([]);

    await userEvent.click(screen.getByTestId('press-anonymous'));
    await userEvent.type(screen.getByTestId('press-input'), 'Phone g1 draft');

    act(() => {
      pressStore.open('g2', 'FRANCE');
      pressStore.setFeed('g2', { power: 'FRANCE', messages: [] });
    });
    rerender(
      <MobilePressSheet
        open={true}
        onClose={onClose}
        press={base({ gameId: 'g2', power: 'FRANCE' })}
      />,
    );

    expect(screen.getByTestId('press-input')).toHaveValue('');
    expect(screen.getByTestId('press-anonymous')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('preserves suggestion orders and reply_to_id when sending fails, and clears them on success', async () => {
    authedFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ detail: 'Server error while sending press.' }),
    });

    render(<PressSection {...base()} />);
    fill([]);
    await tick('GERMANY');

    act(() => {
      suggestionStore.startDraft(
        ['GERMANY'],
        'Spring 1901 Movement',
        false,
        [order, order2],
        'm-orig',
        'GERMANY',
      );
    });
    await userEvent.type(screen.getByTestId('press-input'), 'Counter-proposal');
    await userEvent.click(screen.getByTestId('press-send'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Server error');
    expect(screen.getByTestId('press-input')).toHaveValue('Counter-proposal');

    const preserved = suggestionStore.getState().draft;
    expect(preserved).not.toBeNull();
    expect(preserved?.sourceMessageId).toBe('m-orig');
    expect(preserved?.sourceSender).toBe('GERMANY');
    expect(preserved?.orders).toEqual({
      [order.unit_id]: order,
      [order2.unit_id]: order2,
    });

    // Retrying succeeds and clears the draft.
    await userEvent.click(screen.getByTestId('press-send'));
    expect(lastPost().body).toMatchObject({
      power: 'FRANCE',
      recipients: ['GERMANY'],
      anonymous: false,
      body: 'Counter-proposal',
      orders: [order, order2],
      reply_to_id: 'm-orig',
    });
    await waitFor(() => expect(suggestionStore.getState().draft).toBeNull());
  });

  it('does not clear a newer suggestion draft if the user replaced it while send was in flight', async () => {
    let resolvePost!: (value: unknown) => void;
    authedFetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePost = resolve;
        }),
    );

    render(<PressSection {...base()} />);
    fill([]);
    await tick('GERMANY');

    act(() => {
      suggestionStore.startDraft(['GERMANY'], 'Spring 1901 Movement', false, [
        order,
      ]);
    });
    await userEvent.click(screen.getByTestId('press-send'));

    // Replace the draft while the first send is still in flight.
    act(() => {
      suggestionStore.startDraft(['GERMANY'], 'Spring 1901 Movement', false, [
        order2,
      ]);
    });
    const newerDraft = suggestionStore.getState().draft;

    resolvePost({
      ok: true,
      status: 200,
      json: async () => msg(10, 'FRANCE', '', ['GERMANY'], { orders: [order] }),
    });

    await waitFor(() =>
      expect(screen.queryByTestId('press-message-pending')).toBeNull(),
    );
    expect(suggestionStore.getState().draft).toBe(newerDraft);
  });
});
