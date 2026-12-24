// @vitest-environment jsdom
import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { suggestionStore } from '../lib/suggestionStore';
import type {
  GameState,
  Order,
  PhaseTimer,
  ValidationIssue,
} from '../types/diplomacy';
import { type MatchActionsOptions, useMatchActions } from './useMatchActions';

const supabase = vi.hoisted(() => ({ authedFetch: vi.fn() }));
vi.mock('../lib/supabase', () => supabase);

const TIMER = { deadline: '2026-11-10T12:00:00Z' } as unknown as PhaseTimer;
const state = (over: Partial<GameState> = {}) =>
  ({
    game_id: 'mp_1',
    season: 'Spring',
    year: 1901,
    phase: 'Movement',
    timer: TIMER,
    ...over,
  }) as GameState;
const ISSUE = {
  power: 'FRANCE',
  severity: 'warning',
  unit_ids: ['F_A_PAR'],
  provinces: ['BUR'],
} as unknown as ValidationIssue;
const frenchMove = {
  unit_id: 'F_A_PAR',
  power: 'FRANCE',
  order_type: 'MOVE',
} as unknown as Order;
const germanMove = {
  unit_id: 'G_A_MUN',
  power: 'GERMANY',
  order_type: 'MOVE',
} as unknown as Order;

function reply(status: number, body: unknown) {
  return { ok: status < 400, status, json: async () => body } as Response;
}

let opts: MatchActionsOptions;
function makeOptions(
  over: Partial<MatchActionsOptions> = {},
): MatchActionsOptions {
  return {
    viewMode: 'multiplayer',
    activeGameId: 'mp_1',
    lockedPower: 'FRANCE',
    gameState: state(),
    playerPower: 'FRANCE',
    directEditActive: false,
    sandboxMode: false,
    sandboxGameId: null,
    draftGameId: 'mp_1',
    requireRealBoard: vi.fn(() => true),
    setHypotheticalMatchTimer: vi.fn(),
    triggerToast: vi.fn(),
    setSelectedUnitId: vi.fn(),
    applyServerState: vi.fn(),
    fetchGamesList: vi.fn(async () => {}),
    ...over,
  };
}

/** The one request the hook sent, with its parsed body. */
function sent(index = 0) {
  const [url, init] = supabase.authedFetch.mock.calls[index];
  return {
    url,
    method: init?.method,
    body: init?.body ? JSON.parse(init.body) : undefined,
  };
}

beforeEach(() => {
  supabase.authedFetch.mockReset();
  supabase.authedFetch.mockResolvedValue(reply(200, state()));
  opts = makeOptions();
});

function renderActions(o: MatchActionsOptions = opts) {
  return renderHook((props: MatchActionsOptions) => useMatchActions(props), {
    initialProps: o,
  });
}

describe('useMatchActions: orders', () => {
  it('sends an order to the draft game with the turn it was given on', async () => {
    const next = state({ season: 'Fall' });
    supabase.authedFetch.mockResolvedValue(reply(200, next));
    const { result } = renderActions(makeOptions({ draftGameId: 'sbx_9' }));
    await act(() => result.current.handleUpdateOrder(frenchMove));
    expect(sent()).toEqual({
      url: '/api/order?game_id=sbx_9',
      method: 'POST',
      body: { order: frenchMove, turn: 'Spring 1901 Movement' },
    });
    expect(opts.triggerToast).not.toHaveBeenCalled();
  });

  it('puts the board the server sends back on the map', async () => {
    const next = state({ season: 'Fall' });
    supabase.authedFetch.mockResolvedValue(reply(200, next));
    const o = makeOptions();
    const { result } = renderActions(o);
    await act(() => result.current.handleUpdateOrder(frenchMove));
    expect(o.applyServerState).toHaveBeenCalledWith(next);
  });

  it('refuses a foreign order in a match until Hypothetical Mode or Direct-Edit is on', async () => {
    const o = makeOptions();
    const { result } = renderActions(o);
    await act(() => result.current.handleUpdateOrder(germanMove));
    expect(supabase.authedFetch).not.toHaveBeenCalled();
    expect(o.triggerToast).toHaveBeenCalledWith(
      'Enter Hypothetical Mode to try orders for other powers.',
    );
  });

  it.each([
    ['in Hypothetical Mode', { sandboxMode: true }],
    ['with Direct-Edit on', { directEditActive: true }],
    ['in a sandbox', { viewMode: 'sandbox' as const }],
    ['without a seat', { lockedPower: null }],
  ])('sends a foreign order %s', async (_label, over) => {
    const { result } = renderActions(makeOptions(over));
    await act(() => result.current.handleUpdateOrder(germanMove));
    expect(supabase.authedFetch).toHaveBeenCalledTimes(1);
  });

  it('says why an order was refused, or that it was', async () => {
    supabase.authedFetch.mockResolvedValueOnce(
      reply(400, { detail: 'No such province' }),
    );
    supabase.authedFetch.mockResolvedValueOnce(reply(409, {}));
    const o = makeOptions();
    const { result } = renderActions(o);
    await act(() => result.current.handleUpdateOrder(frenchMove));
    await act(() => result.current.handleUpdateOrder(frenchMove));
    expect(o.triggerToast).toHaveBeenNthCalledWith(1, 'No such province');
    expect(o.triggerToast).toHaveBeenNthCalledWith(
      2,
      'That order was not accepted.',
    );
    expect(o.applyServerState).not.toHaveBeenCalled();
  });

  it('clears every order of the player’s power on the draft game', async () => {
    const next = state({ phase: 'Retreats' });
    supabase.authedFetch.mockResolvedValue(reply(200, next));
    const o = makeOptions({ draftGameId: 'sbx_9' });
    const { result } = renderActions(o);
    await act(() => result.current.handleClearAllOrders());
    expect(sent()).toEqual({
      url: '/api/orders/clear-all?game_id=sbx_9',
      method: 'POST',
      body: { power: 'FRANCE' },
    });
    expect(o.applyServerState).toHaveBeenCalledWith(next);
    expect(o.setSelectedUnitId).toHaveBeenCalledWith(null);
    expect(o.triggerToast).toHaveBeenCalledWith(
      'Cleared all orders for France.',
    );
  });

  it('clears for the power on screen, which in a sandbox is not a seat', async () => {
    const { result } = renderActions(
      makeOptions({ viewMode: 'sandbox', lockedPower: null }),
    );
    await act(() => result.current.handleClearAllOrders());
    expect(sent().body).toEqual({ power: 'FRANCE' });
  });

  it('clears nothing without a board, or when the server says no', async () => {
    const o = makeOptions({ gameState: null });
    const { result } = renderActions(o);
    await act(() => result.current.handleClearAllOrders());
    expect(supabase.authedFetch).not.toHaveBeenCalled();

    supabase.authedFetch.mockResolvedValue(reply(403, {}));
    const o2 = makeOptions();
    const second = renderActions(o2);
    await act(() => second.result.current.handleClearAllOrders());
    expect(o2.applyServerState).not.toHaveBeenCalled();
    expect(o2.triggerToast).toHaveBeenCalledWith(
      'Orders could not be cleared.',
    );
  });
});

describe('useMatchActions: finalize', () => {
  it('finalizes on the real game with the turn, then refreshes the lobby', async () => {
    const next = state({ finalized_powers: ['FRANCE'] } as Partial<GameState>);
    supabase.authedFetch.mockResolvedValue(
      reply(200, { state: next, requires_confirmation: false, issues: [] }),
    );
    const o = makeOptions({ draftGameId: 'sbx_9' });
    const { result } = renderActions(o);
    await act(() => result.current.handleFinalizeClick());
    expect(sent()).toEqual({
      url: '/api/finalize?game_id=mp_1',
      method: 'POST',
      body: { power: 'FRANCE', force: false, turn: 'Spring 1901 Movement' },
    });
    expect(o.applyServerState).toHaveBeenCalledWith(next);
    expect(o.triggerToast).toHaveBeenCalledWith(
      'French Republic orders locked & finalized!',
    );
    expect(o.fetchGamesList).toHaveBeenCalledTimes(1);
    expect(result.current.sanityModalOpen).toBe(false);
  });

  it('opens the Sanity Check modal on problems, and closes it when forced through', async () => {
    supabase.authedFetch.mockResolvedValueOnce(
      reply(200, {
        state: state(),
        requires_confirmation: true,
        issues: [ISSUE],
      }),
    );
    const o = makeOptions();
    const { result } = renderActions(o);
    await act(() => result.current.handleFinalizeClick(false));
    expect(result.current.sanityModalOpen).toBe(true);
    expect(result.current.sanityModalIssues).toEqual([ISSUE]);
    expect(o.triggerToast).not.toHaveBeenCalled();
    expect(o.fetchGamesList).not.toHaveBeenCalled();

    supabase.authedFetch.mockResolvedValueOnce(
      reply(200, { state: state(), requires_confirmation: false, issues: [] }),
    );
    await act(() => result.current.handleFinalizeClick(true));
    expect(sent(1).body.force).toBe(true);
    expect(result.current.sanityModalOpen).toBe(false);
  });

  it('closes the modal and says why when the server refuses', async () => {
    supabase.authedFetch.mockResolvedValueOnce(
      reply(200, {
        state: state(),
        requires_confirmation: true,
        issues: [ISSUE],
      }),
    );
    supabase.authedFetch.mockResolvedValueOnce(
      reply(409, { detail: 'The turn has moved on.' }),
    );
    supabase.authedFetch.mockResolvedValueOnce(reply(500, {}));
    const o = makeOptions();
    const { result } = renderActions(o);
    await act(() => result.current.handleFinalizeClick());
    await act(() => result.current.handleFinalizeClick(true));
    expect(result.current.sanityModalOpen).toBe(false);
    expect(o.triggerToast).toHaveBeenLastCalledWith('The turn has moved on.');
    await act(() => result.current.handleFinalizeClick(true));
    expect(o.triggerToast).toHaveBeenLastCalledWith(
      'Could not finalize your orders.',
    );
  });

  it('the modal can be closed from outside', async () => {
    supabase.authedFetch.mockResolvedValueOnce(
      reply(200, {
        state: state(),
        requires_confirmation: true,
        issues: [ISSUE],
      }),
    );
    const { result } = renderActions();
    await act(() => result.current.handleFinalizeClick());
    act(() => result.current.setSanityModalOpen(false));
    expect(result.current.sanityModalOpen).toBe(false);
  });

  it('the modal closes when the player leaves the board', async () => {
    const warned = reply(200, {
      state: state(),
      requires_confirmation: true,
      issues: [ISSUE],
    });
    for (const away of [
      { viewMode: 'lobby' as const },
      { activeGameId: 'mp_2' },
    ]) {
      supabase.authedFetch.mockResolvedValueOnce(warned);
      const { result, rerender } = renderActions();
      await act(() => result.current.handleFinalizeClick());
      expect(result.current.sanityModalOpen).toBe(true);
      rerender(makeOptions(away));
      expect(result.current.sanityModalOpen).toBe(false);
    }
  });

  it('a warning that arrives after the player left the board opens nothing', async () => {
    let answer: (res: Response) => void = () => {};
    supabase.authedFetch.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
    );
    const { result, rerender } = renderActions();
    let finalized: Promise<void> = Promise.resolve();
    act(() => {
      finalized = result.current.handleFinalizeClick();
    });
    rerender(makeOptions({ viewMode: 'lobby' }));
    await act(async () => {
      answer(
        reply(200, {
          state: state(),
          requires_confirmation: true,
          issues: [ISSUE],
        }),
      );
      await finalized;
    });
    expect(result.current.sanityModalOpen).toBe(false);
  });

  it('unlocks the real orders, then refreshes the lobby', async () => {
    const next = state({ season: 'Fall' });
    supabase.authedFetch.mockResolvedValue(reply(200, next));
    const o = makeOptions({ draftGameId: 'sbx_9' });
    const { result } = renderActions(o);
    await act(() => result.current.handleUnfinalizeClick());
    expect(sent()).toEqual({
      url: '/api/unfinalize?game_id=mp_1',
      method: 'POST',
      body: { power: 'FRANCE' },
    });
    expect(o.applyServerState).toHaveBeenCalledWith(next);
    expect(o.triggerToast).toHaveBeenCalledWith('Orders unlocked for editing.');
    expect(o.fetchGamesList).toHaveBeenCalledTimes(1);
  });

  it('does nothing real from a private sandbox, or without a board', async () => {
    const requireRealBoard = vi.fn(() => false);
    const { result } = renderActions(makeOptions({ requireRealBoard }));
    await act(() => result.current.handleFinalizeClick());
    await act(() => result.current.handleUnfinalizeClick());
    await act(() => result.current.handleAdjudicateTurn());
    expect(requireRealBoard.mock.calls).toEqual([
      ['finalize your real orders'],
      ['unlock your real orders'],
      ['resolve the real turn'],
    ]);

    const noBoard = renderActions(makeOptions({ gameState: null }));
    await act(() => noBoard.result.current.handleFinalizeClick());
    await act(() => noBoard.result.current.handleUnfinalizeClick());
    await act(() => noBoard.result.current.handleAdjudicateTurn());
    expect(supabase.authedFetch).not.toHaveBeenCalled();
  });
});

/** A button wired like the map's and the sheet's Resolve buttons. */
function ResolveButton({ o }: { o: MatchActionsOptions }) {
  const { handleAdjudicateTurn } = useMatchActions(o);
  return (
    <button type="button" onClick={handleAdjudicateTurn}>
      Resolve
    </button>
  );
}

describe('useMatchActions: resolve', () => {
  it('a double click resolves the turn once', async () => {
    let finish: (r: Response) => void = () => {};
    supabase.authedFetch.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    const o = makeOptions();
    render(<ResolveButton o={o} />);
    const user = userEvent.setup();
    await user.dblClick(screen.getByRole('button', { name: 'Resolve' }));
    expect(supabase.authedFetch).toHaveBeenCalledTimes(1);
    await act(async () => finish(reply(200, state({ season: 'Fall' }))));
    // Once the first one is back, the next click resolves again.
    await user.click(screen.getByRole('button', { name: 'Resolve' }));
    expect(supabase.authedFetch).toHaveBeenCalledTimes(2);
  });

  it('a failed resolve does not block the next one', async () => {
    supabase.authedFetch.mockRejectedValueOnce(new Error('offline'));
    const o = makeOptions();
    render(<ResolveButton o={o} />);
    const user = userEvent.setup();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await user.click(screen.getByRole('button', { name: 'Resolve' }));
    await user.click(screen.getByRole('button', { name: 'Resolve' }));
    expect(supabase.authedFetch).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });

  it('resolves the real game at the turn on screen, then says where it is now', async () => {
    const next = state({ season: 'Fall', phase: 'Movement' });
    supabase.authedFetch.mockResolvedValue(reply(200, next));
    const o = makeOptions({ draftGameId: 'sbx_9' });
    const { result } = renderActions(o);
    await act(() => result.current.handleAdjudicateTurn());
    expect(sent()).toEqual({
      url: '/api/adjudicate?game_id=mp_1&turn=Spring+1901+Movement',
      method: 'POST',
      body: undefined,
    });
    expect(o.applyServerState).toHaveBeenCalledWith(next);
    expect(o.setSelectedUnitId).toHaveBeenCalledWith(null);
    expect(o.triggerToast).toHaveBeenCalledWith(
      'Turn resolved! Now in Fall 1901 (Movement Phase).',
    );
    expect(o.fetchGamesList).toHaveBeenCalledTimes(1);
  });

  it('steps the hypothetical branch forward in sandboxMode without reloading games list', async () => {
    const next = state({
      game_id: 'sbx_9',
      season: 'Fall',
      phase: 'Movement',
    });
    supabase.authedFetch.mockResolvedValue(reply(200, next));
    const requireRealBoard = vi.fn(() => false);
    const o = makeOptions({
      sandboxMode: true,
      sandboxGameId: 'sbx_9',
      draftGameId: 'sbx_9',
      requireRealBoard,
    });
    const { result } = renderActions(o);
    await act(() => result.current.handleAdjudicateTurn());
    expect(requireRealBoard).not.toHaveBeenCalled();
    expect(sent()).toEqual({
      url: '/api/adjudicate?game_id=sbx_9&turn=Spring+1901+Movement',
      method: 'POST',
      body: undefined,
    });
    expect(o.applyServerState).toHaveBeenCalledWith(next);
    expect(o.setSelectedUnitId).toHaveBeenCalledWith(null);
    expect(o.triggerToast).toHaveBeenCalledWith(
      'Hypothetical turn stepped to Fall 1901 (Movement Phase).',
    );
    expect(o.fetchGamesList).not.toHaveBeenCalled();
  });

  it('names the winner, and says why a resolve was refused', async () => {
    supabase.authedFetch.mockResolvedValueOnce(
      reply(200, state({ winner: 'GERMANY' } as Partial<GameState>)),
    );
    supabase.authedFetch.mockResolvedValueOnce(
      reply(409, { detail: 'Already resolved.' }),
    );
    supabase.authedFetch.mockResolvedValueOnce(reply(500, {}));
    const o = makeOptions();
    const { result } = renderActions(o);
    await act(() => result.current.handleAdjudicateTurn());
    expect(o.triggerToast).toHaveBeenLastCalledWith(
      'German Empire has won the game!',
    );
    await act(() => result.current.handleAdjudicateTurn());
    expect(o.triggerToast).toHaveBeenLastCalledWith('Already resolved.');
    await act(() => result.current.handleAdjudicateTurn());
    expect(o.triggerToast).toHaveBeenLastCalledWith(
      'Could not resolve the turn.',
    );
    expect(o.fetchGamesList).toHaveBeenCalledTimes(1);
  });
});

describe('useMatchActions: the turn clock', () => {
  it('posts a clock action for the real game and shows the board it sends back', async () => {
    const next = state({ season: 'Fall' });
    supabase.authedFetch.mockResolvedValue(reply(200, next));
    const o = makeOptions({ draftGameId: 'sbx_9' });
    const { result } = renderActions(o);
    await act(() =>
      result.current.postTimerAction('vote', {
        power: 'FRANCE',
        choice: 'pause',
      }),
    );
    expect(sent()).toEqual({
      url: '/api/games/mp_1/timer/vote',
      method: 'POST',
      body: { power: 'FRANCE', choice: 'pause' },
    });
    expect(o.applyServerState).toHaveBeenCalledWith(next);
    expect(o.setHypotheticalMatchTimer).not.toHaveBeenCalled();
  });

  it('sends an empty body by default', async () => {
    const { result } = renderActions();
    await act(() => result.current.postTimerAction('start'));
    expect(sent().url).toBe('/api/games/mp_1/timer/start');
    expect(sent().body).toEqual({});
  });

  it('only moves the clock behind a private sandbox', async () => {
    const later = { deadline: '2026-11-10T13:00:00Z' } as unknown as PhaseTimer;
    supabase.authedFetch.mockResolvedValueOnce(
      reply(200, state({ timer: later })),
    );
    supabase.authedFetch.mockResolvedValueOnce(
      reply(200, state({ timer: undefined } as Partial<GameState>)),
    );
    const o = makeOptions({ sandboxGameId: 'sbx_9', draftGameId: 'sbx_9' });
    const { result } = renderActions(o);
    await act(() => result.current.postTimerAction('extend'));
    await act(() => result.current.postTimerAction('ready'));
    expect(o.setHypotheticalMatchTimer).toHaveBeenNthCalledWith(1, later);
    expect(o.setHypotheticalMatchTimer).toHaveBeenNthCalledWith(2, null);
    expect(o.applyServerState).not.toHaveBeenCalled();
  });

  it('says why the clock refused', async () => {
    supabase.authedFetch.mockResolvedValueOnce(
      reply(403, { detail: 'Only the host can start the clock.' }),
    );
    supabase.authedFetch.mockResolvedValueOnce(reply(400, {}));
    const o = makeOptions();
    const { result } = renderActions(o);
    await act(() => result.current.postTimerAction('start'));
    await act(() => result.current.postTimerAction('start'));
    expect(vi.mocked(o.triggerToast).mock.calls).toEqual([
      ['Only the host can start the clock.'],
      ['The clock did not accept that.'],
    ]);
    expect(o.applyServerState).not.toHaveBeenCalled();
  });
});

describe('useMatchActions: optimistic order callbacks', () => {
  it('calls beginOptimisticOrder before fetch finishes and settles on 200', async () => {
    let resolveFetch!: (r: Response) => void;
    supabase.authedFetch.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const beginOptimisticOrder = vi.fn(() => 42);
    const settleOptimisticOrder = vi.fn();
    const o = makeOptions({
      draftGameId: 'sbx_9',
      beginOptimisticOrder,
      settleOptimisticOrder,
    });
    const { result } = renderActions(o);

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.handleUpdateOrder(frenchMove);
    });
    expect(beginOptimisticOrder).toHaveBeenCalledWith('sbx_9', frenchMove);
    expect(settleOptimisticOrder).not.toHaveBeenCalled();

    const next = state({ state_revision: 2 });
    await act(async () => {
      resolveFetch(reply(200, next));
      await pending;
    });
    expect(settleOptimisticOrder).toHaveBeenCalledWith(42, next);
  });

  it('settles optimistic order without state on HTTP error or network failure', async () => {
    const beginOptimisticOrder = vi.fn(() => 7);
    const settleOptimisticOrder = vi.fn();
    const o = makeOptions({ beginOptimisticOrder, settleOptimisticOrder });
    const { result } = renderActions(o);

    supabase.authedFetch.mockResolvedValueOnce(
      reply(409, { detail: 'Too late.' }),
    );
    await act(() => result.current.handleUpdateOrder(frenchMove));
    expect(settleOptimisticOrder).toHaveBeenCalledWith(7);
    expect(o.triggerToast).toHaveBeenCalledWith('Too late.');

    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    supabase.authedFetch.mockRejectedValueOnce(new Error('offline'));
    await act(() => result.current.handleUpdateOrder(frenchMove));
    expect(settleOptimisticOrder).toHaveBeenCalledTimes(2);
    expect(settleOptimisticOrder).toHaveBeenLastCalledWith(7);
    spy.mockRestore();
  });

  it('skips optimistic update when a foreign multiplayer order is refused', async () => {
    const beginOptimisticOrder = vi.fn(() => 1);
    const o = makeOptions({ beginOptimisticOrder });
    const { result } = renderActions(o);
    await act(() => result.current.handleUpdateOrder(germanMove));
    expect(beginOptimisticOrder).not.toHaveBeenCalled();
  });

  it('clears pending orders before applying clear-all or adopted suggestion state', async () => {
    const clearPendingOrders = vi.fn();
    const o = makeOptions({ clearPendingOrders });
    const { result } = renderActions(o);

    const cleared = state({ state_revision: 3 });
    supabase.authedFetch.mockResolvedValueOnce(reply(200, cleared));
    await act(() => result.current.handleClearAllOrders());
    expect(clearPendingOrders).toHaveBeenCalledTimes(1);
    expect(o.applyServerState).toHaveBeenCalledWith(cleared);

    const adopted = state({ state_revision: 4 });
    supabase.authedFetch.mockResolvedValueOnce(reply(200, adopted));
    await act(async () => {
      const err = await suggestionStore.adopt([frenchMove]);
      expect(err).toBeNull();
    });
    expect(clearPendingOrders).toHaveBeenCalledTimes(2);
    expect(o.applyServerState).toHaveBeenCalledWith(adopted);
  });

  it('waits for in-flight /api/order to settle before sending /api/finalize (#766)', async () => {
    let resolveOrder!: (r: Response) => void;
    const orderResponse = new Promise<Response>((resolve) => {
      resolveOrder = resolve;
    });
    const orderDone = state({ state_revision: 2 });
    const finalizedState = state({
      state_revision: 3,
      finalized_powers: ['FRANCE'],
    });
    supabase.authedFetch
      .mockImplementationOnce(() => orderResponse)
      .mockResolvedValueOnce(
        reply(200, {
          finalized: true,
          requires_confirmation: false,
          issues: [],
          state: finalizedState,
        }),
      );

    const o = makeOptions();
    const { result } = renderActions(o);

    let orderPromise!: Promise<unknown>;
    let finalizePromise!: Promise<void>;
    act(() => {
      orderPromise = result.current.handleUpdateOrder(frenchMove);
      finalizePromise = result.current.handleFinalizeClick();
    });

    // /api/finalize must not be sent while /api/order is still in flight
    expect(supabase.authedFetch).toHaveBeenCalledTimes(1);
    expect(sent(0).url).toBe('/api/order?game_id=mp_1');

    await act(async () => {
      resolveOrder(reply(200, orderDone));
      await Promise.all([orderPromise, finalizePromise]);
    });

    expect(supabase.authedFetch).toHaveBeenCalledTimes(2);
    expect(sent(1).url).toBe('/api/finalize?game_id=mp_1');
    expect(o.applyServerState).toHaveBeenCalledWith(finalizedState);
  });

  it('aborts /api/finalize and surfaces error when an in-flight /api/order fails (#766)', async () => {
    let resolveOrder!: (r: Response) => void;
    const orderResponse = new Promise<Response>((resolve) => {
      resolveOrder = resolve;
    });
    supabase.authedFetch.mockImplementationOnce(() => orderResponse);

    const o = makeOptions();
    const { result } = renderActions(o);

    let orderPromise!: Promise<unknown>;
    let finalizePromise!: Promise<void>;
    act(() => {
      orderPromise = result.current.handleUpdateOrder(frenchMove);
      finalizePromise = result.current.handleFinalizeClick();
    });

    await act(async () => {
      resolveOrder(reply(409, { detail: 'Too late.' }));
      await Promise.all([orderPromise, finalizePromise]);
    });

    expect(supabase.authedFetch).toHaveBeenCalledTimes(1);
    expect(o.triggerToast).toHaveBeenCalledWith('Too late.');
  });

  it('waits for in-flight /api/order before sending /api/adjudicate and aborts on failure (#766)', async () => {
    let resolveOrder!: (r: Response) => void;
    const orderResponse = new Promise<Response>((resolve) => {
      resolveOrder = resolve;
    });
    const nextTurn = state({ season: 'Fall', state_revision: 3 });
    supabase.authedFetch
      .mockImplementationOnce(() => orderResponse)
      .mockResolvedValueOnce(reply(200, nextTurn));

    const o = makeOptions();
    const { result } = renderActions(o);

    let orderPromise!: Promise<unknown>;
    let adjudicatePromise!: Promise<void>;
    act(() => {
      orderPromise = result.current.handleUpdateOrder(frenchMove);
      adjudicatePromise = result.current.handleAdjudicateTurn();
    });

    expect(supabase.authedFetch).toHaveBeenCalledTimes(1);
    expect(sent(0).url).toBe('/api/order?game_id=mp_1');

    await act(async () => {
      resolveOrder(reply(200, state({ state_revision: 2 })));
      await Promise.all([orderPromise, adjudicatePromise]);
    });

    expect(supabase.authedFetch).toHaveBeenCalledTimes(2);
    expect(sent(1).url).toBe(
      '/api/adjudicate?game_id=mp_1&turn=Spring+1901+Movement',
    );

    // Also aborts if the pending order rejects with a network error
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let rejectOrder!: (err: Error) => void;
    const failingOrder = new Promise<Response>((_res, rej) => {
      rejectOrder = rej;
    });
    supabase.authedFetch.mockReset();
    supabase.authedFetch.mockImplementationOnce(() => failingOrder);

    act(() => {
      orderPromise = result.current.handleUpdateOrder(frenchMove);
      adjudicatePromise = result.current.handleAdjudicateTurn();
    });

    await act(async () => {
      rejectOrder(new Error('network down'));
      await Promise.all([orderPromise, adjudicatePromise]);
    });

    expect(supabase.authedFetch).toHaveBeenCalledTimes(1);
    expect(o.triggerToast).toHaveBeenCalledWith(
      'Could not save that order. Please try again.',
    );
    spy.mockRestore();
  });
});

describe('useMatchActions: failures say so (#1030)', () => {
  it("shows the server's reason when an unlock is refused", async () => {
    supabase.authedFetch.mockResolvedValue(
      reply(409, { detail: 'The turn has already resolved.' }),
    );
    const { result } = renderActions();
    await act(() => result.current.handleUnfinalizeClick());
    expect(opts.triggerToast).toHaveBeenCalledExactlyOnceWith(
      'The turn has already resolved.',
    );
    expect(opts.applyServerState).not.toHaveBeenCalled();
  });

  type Actions = ReturnType<typeof useMatchActions>;
  it.each<[string, (a: Actions) => Promise<void>, string]>([
    [
      'unlock',
      (a) => a.handleUnfinalizeClick(),
      'Could not unlock your orders. Please try again.',
    ],
    [
      'finalize',
      (a) => a.handleFinalizeClick(),
      'Could not finalize your orders. Please try again.',
    ],
    [
      'clear all',
      (a) => a.handleClearAllOrders(),
      'Could not clear your orders. Please try again.',
    ],
    [
      'turn clock',
      (a) => a.postTimerAction('start'),
      'Could not reach the clock. Please try again.',
    ],
    [
      'resolve turn',
      (a) => a.handleAdjudicateTurn(),
      'Could not resolve the turn. Please try again.',
    ],
  ])('says so when %s cannot reach the server', async (_name, run, msg) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    supabase.authedFetch.mockRejectedValue(new TypeError('offline'));
    const { result } = renderActions();
    await act(() => run(result.current));
    expect(opts.triggerToast).toHaveBeenCalledExactlyOnceWith(msg);
  });
});
