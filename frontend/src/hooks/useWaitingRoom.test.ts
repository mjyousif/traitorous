// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { game, ME, seat } from '../components/lobby/lobby.testkit';
import type { MultiplayerGameSummary } from '../types/diplomacy';
import { reply, STATE } from './useSeatActions.testkit';
import { type UseWaitingRoomOptions, useWaitingRoom } from './useWaitingRoom';

const supabase = vi.hoisted(() => ({ authedFetch: vi.fn() }));
vi.mock('../lib/supabase', () => supabase);

const seated = game({
  status: 'pregame',
  participants: {
    FRANCE: seat('FRANCE', 'host'),
    GERMANY: seat('GERMANY', ME.id),
  },
  host_power: 'FRANCE',
});
const removed = game({
  status: 'pregame',
  participants: { FRANCE: seat('FRANCE', 'host') },
  host_power: 'FRANCE',
});

function options(over: Partial<UseWaitingRoomOptions> = {}) {
  return {
    summary: seated,
    authUser: ME,
    lockedPower: 'GERMANY',
    setLockedPower: vi.fn(),
    setActiveGameSummary: vi.fn(),
    applyServerState: vi.fn(),
    triggerToast: vi.fn(),
    releaseSeat: vi.fn(async () => {}),
    ...over,
  } satisfies UseWaitingRoomOptions;
}

function renderRoom(o: UseWaitingRoomOptions) {
  return renderHook((props: UseWaitingRoomOptions) => useWaitingRoom(props), {
    initialProps: o,
  });
}

beforeEach(() => supabase.authedFetch.mockReset());

describe('useWaitingRoom', () => {
  it('tells a player the host removed them and forgets their seat', () => {
    const o = options();
    const view = renderRoom(o);
    view.rerender({ ...o, summary: removed });
    expect(o.triggerToast).toHaveBeenCalledWith(
      'The host removed you from this game.',
    );
    expect(o.setLockedPower).toHaveBeenCalledWith(null);
  });

  it('says nothing when the player leaves their own seat', async () => {
    let finishLeave = () => {};
    const o = options({
      releaseSeat: vi.fn(
        () => new Promise<void>((done) => (finishLeave = done)),
      ),
    });
    const view = renderRoom(o);
    let leaving: Promise<void> = Promise.resolve();
    act(() => {
      leaving = view.result.current.leave('GERMANY');
    });
    // The socket reports the empty seat before the leave's own reply arrives.
    view.rerender({ ...o, summary: removed });
    await act(async () => {
      finishLeave();
      await leaving;
    });
    expect(o.releaseSeat).toHaveBeenCalledWith('mp_1', 'GERMANY');
    expect(o.triggerToast).not.toHaveBeenCalled();
  });

  it('says nothing when a player moves to another seat', () => {
    const o = options();
    const view = renderRoom(o);
    const moved: MultiplayerGameSummary = {
      ...removed,
      participants: { ...removed.participants, ITALY: seat('ITALY', ME.id) },
    };
    view.rerender({ ...o, summary: moved });
    expect(o.triggerToast).not.toHaveBeenCalled();
  });

  it('starts the game and shows the board the server sends back', async () => {
    const started = { ...seated, status: 'active' as const };
    supabase.authedFetch.mockResolvedValue(
      reply(200, { state: STATE, provinces: {}, summary: started }),
    );
    const o = options();
    const view = renderRoom(o);
    let ok = false;
    await act(async () => {
      ok = await view.result.current.startGame();
    });
    expect(ok).toBe(true);
    const [url, init] = supabase.authedFetch.mock.calls[0];
    expect(url).toMatch(/\/games\/mp_1\/start$/);
    expect(init.method).toBe('POST');
    expect(o.applyServerState).toHaveBeenCalledWith(STATE);
    expect(o.setActiveGameSummary).toHaveBeenCalledWith(started);
    expect(view.result.current.pending).toBeNull();
  });

  it("shows the server's reason when Start is refused", async () => {
    supabase.authedFetch.mockResolvedValue(
      reply(409, { detail: 'A game needs at least two players to start.' }),
    );
    const o = options();
    const view = renderRoom(o);
    await act(async () => {
      await view.result.current.startGame();
    });
    expect(o.triggerToast).toHaveBeenCalledWith(
      'A game needs at least two players to start.',
    );
    expect(o.applyServerState).not.toHaveBeenCalled();
  });

  it('removes a player by their seat', async () => {
    supabase.authedFetch.mockResolvedValue(
      reply(200, { state: STATE, provinces: {}, summary: removed }),
    );
    const o = options({ authUser: { ...ME, id: 'host' } });
    const view = renderRoom(o);
    await act(async () => {
      await view.result.current.removePlayer('GERMANY');
    });
    const [url, init] = supabase.authedFetch.mock.calls[0];
    expect(url).toMatch(/\/games\/mp_1\/remove-player$/);
    expect(JSON.parse(init.body)).toEqual({ power: 'GERMANY' });
    expect(o.setActiveGameSummary).toHaveBeenCalledWith(removed);
  });

  it('moves a drawn player to the country they drew, and tells them', () => {
    const rules = {
      press: 'full' as const,
      start_unlock: 'full' as const,
      inactive_powers: [],
      assignment: 'random' as const,
      starting_forces: 'standard' as const,
    };
    const pool = { ...seated, rules };
    const o = options({ summary: pool });
    const view = renderRoom(o);
    view.rerender({
      ...o,
      summary: game({
        status: 'active',
        rules,
        participants: {
          FRANCE: seat('FRANCE', ME.id),
          GERMANY: seat('GERMANY', 'host'),
        },
        host_power: 'GERMANY',
      }),
    });
    expect(o.setLockedPower).toHaveBeenCalledWith('FRANCE');
    expect(o.triggerToast).toHaveBeenCalledWith('You drew France.');
  });
});
