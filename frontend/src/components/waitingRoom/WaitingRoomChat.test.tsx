// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pressStore } from '../../lib/pressStore';
import type { PressMessage } from '../../types/diplomacy';
import { seat } from '../lobby/lobby.testkit';
import { WaitingRoomChat } from './WaitingRoomChat';

const supabase = vi.hoisted(() => ({ authedFetch: vi.fn() }));
vi.mock('../../lib/supabase', () => supabase);

const reply = (status: number, body: unknown) =>
  ({ ok: status < 400, status, json: async () => body }) as Response;

const message = (over: Partial<PressMessage> = {}): PressMessage => ({
  id: 'm1',
  seq: 1,
  sender: 'GERMANY',
  anonymous: false,
  recipients: [],
  body: 'Evening, all.',
  sent_at: '2026-12-07T10:00:00+00:00',
  season: 'Spring',
  year: 1901,
  phase: 'Movement',
  orders: [],
  waiting_room: true,
  seat_since: '2026-01-01',
  ...over,
});

const participants = {
  FRANCE: seat('FRANCE', 'me', 'Ada'),
  GERMANY: seat('GERMANY', 'bob', 'Metternich'),
};

function renderChat(noPress = false) {
  return render(
    <WaitingRoomChat
      gameId="mp_1"
      power="FRANCE"
      participants={participants}
      noPress={noPress}
    />,
  );
}

beforeEach(() => {
  supabase.authedFetch.mockReset();
  pressStore.reset();
});
afterEach(() => pressStore.reset());

describe('WaitingRoomChat', () => {
  it("reads the seat's press and names who wrote it", async () => {
    supabase.authedFetch.mockResolvedValue(
      reply(200, { power: 'FRANCE', messages: [message()], last_read: {} }),
    );
    renderChat();
    expect(await screen.findByText('Evening, all.')).toBeInTheDocument();
    expect(screen.getByTestId('press-player-name')).toHaveTextContent(
      'Metternich',
    );
    expect(screen.getByText('Waiting room')).toBeInTheDocument();
    const [url] = supabase.authedFetch.mock.calls[0];
    expect(url).toMatch(/\/press\?game_id=mp_1&power=FRANCE/);
  });

  it('sends a signed public message with nothing attached', async () => {
    const user = userEvent.setup();
    supabase.authedFetch.mockResolvedValueOnce(
      reply(200, { power: 'FRANCE', messages: [], last_read: {} }),
    );
    renderChat();
    const input = screen.getByTestId('press-input');
    await waitFor(() => expect(input).toBeEnabled());
    supabase.authedFetch.mockResolvedValueOnce(
      reply(
        200,
        message({ id: 'm2', sender: 'FRANCE', body: 'Welcome!', seq: 1 }),
      ),
    );
    await user.type(input, 'Welcome!{Enter}');

    const [, init] = supabase.authedFetch.mock.calls[1];
    expect(JSON.parse(init.body)).toEqual({
      power: 'FRANCE',
      recipients: [],
      anonymous: false,
      body: 'Welcome!',
      orders: [],
    });
    expect(await screen.findByText('Welcome!')).toBeInTheDocument();
    expect(input).toHaveValue('');
    // No mask button: the waiting room's chat is always signed.
    expect(
      screen.queryByRole('button', { name: /anonymous/i }),
    ).not.toBeInTheDocument();
  });

  it('keeps what is typed while a message is on its way (#1055)', async () => {
    const user = userEvent.setup();
    supabase.authedFetch.mockResolvedValueOnce(
      reply(200, { power: 'FRANCE', messages: [], last_read: {} }),
    );
    renderChat();
    const input = screen.getByTestId('press-input');
    await waitFor(() => expect(input).toBeEnabled());

    let answer!: (res: unknown) => void;
    const hold = () =>
      supabase.authedFetch.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
    hold();
    await user.type(input, 'One{Enter}Two');
    expect(input).toHaveValue('Two');
    await act(async () =>
      answer(
        reply(
          200,
          message({ id: 'm2', sender: 'FRANCE', body: 'One', seq: 1 }),
        ),
      ),
    );
    expect(input).toHaveValue('Two');

    // A refused message comes back above whatever was typed after it.
    hold();
    await user.type(input, '{Enter}Three');
    await act(async () => answer(reply(429, { detail: 'Too quick.' })));
    expect(input).toHaveValue('Two\nThree');
    expect(screen.getByRole('alert')).toHaveTextContent('Too quick.');
  });

  it('says a no-press game clears the chat at the start', async () => {
    supabase.authedFetch.mockResolvedValue(
      reply(200, { power: 'FRANCE', messages: [], last_read: {} }),
    );
    renderChat(true);
    expect(await screen.findByTestId('press-destination')).toHaveTextContent(
      'Cleared when the game starts.',
    );
  });
});
