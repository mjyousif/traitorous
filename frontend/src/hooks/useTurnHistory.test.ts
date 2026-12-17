// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TurnHistoryEntry, TurnRecord } from '../types/diplomacy';
import { useTurnHistory } from './useTurnHistory';

vi.mock('../lib/supabase', () => {
  const getAuthHeaders = vi.fn(async () => ({
    Authorization: 'Bearer test-token',
  }));
  return {
    getAuthHeaders,
    authedFetch: vi.fn(async (url: string, init: RequestInit = {}) =>
      fetch(url, {
        ...init,
        headers: {
          ...(init.headers as Record<string, string> | undefined),
          ...(await getAuthHeaders()),
        },
      }),
    ),
  };
});

const S1901M: TurnHistoryEntry = {
  index: 0,
  season: 'Spring',
  year: 1901,
  phase: 'Movement',
};
const F1901M: TurnHistoryEntry = {
  index: 1,
  season: 'Fall',
  year: 1901,
  phase: 'Movement',
};
const W1901A: TurnHistoryEntry = {
  index: 2,
  season: 'Winter',
  year: 1901,
  phase: 'Adjustments',
};

const recordFor = (entry: TurnHistoryEntry): TurnRecord => ({
  ...entry,
  units: [],
  orders: {},
  ownership: {},
  resolution: {
    resolutions: {},
    summary: [],
  } as unknown as TurnRecord['resolution'],
});

/**
 * A fake backend for `/api/history`: `list` is what the history list returns, and each
 * record is built from the entry at that index unless `failRecord` says otherwise.
 */
function mockHistoryApi(initial: TurnHistoryEntry[]) {
  const api = {
    list: initial,
    failRecord: false,
    calls: [] as { url: string; headers: Record<string, string> }[],
  };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    api.calls.push({
      url,
      headers: (init?.headers ?? {}) as Record<string, string>,
    });
    const path = new URL(url, 'http://localhost').pathname;
    const match = path.match(/^\/api\/history\/(\d+)$/);
    if (match) {
      const entry = api.list[Number(match[1])];
      if (!entry || api.failRecord) return new Response(null, { status: 404 });
      return Response.json(recordFor(entry));
    }
    return Response.json(api.list);
  });
  vi.stubGlobal('fetch', fetchMock);
  return api;
}

const recordCalls = (api: ReturnType<typeof mockHistoryApi>) =>
  api.calls.filter((c) => /\/history\/\d+/.test(c.url));

const baseOptions = {
  gameId: 'match_1',
  liveTurnKey: 'Spring 1902 Movement',
  passcode: null as string | null,
  enabled: true,
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useTurnHistory', () => {
  it('asks for nothing in the lobby', async () => {
    const api = mockHistoryApi([S1901M]);
    const { result } = renderHook(() =>
      useTurnHistory({ ...baseOptions, enabled: false }),
    );
    await act(async () => {});
    expect(api.calls).toHaveLength(0);
    expect(result.current.entries).toEqual([]);
    expect(result.current.viewIndex).toBeNull();
  });

  it("loads the game's resolved phases with the player's token", async () => {
    const api = mockHistoryApi([S1901M, F1901M]);
    const { result } = renderHook(() => useTurnHistory(baseOptions));
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    expect(api.calls[0].url).toBe('/api/history?game_id=match_1');
    expect(api.calls[0].headers).toEqual({
      Authorization: 'Bearer test-token',
    });
    expect(result.current.viewIndex).toBeNull();
    expect(result.current.turn).toBeNull();
  });

  it('presents the passcode of a private match', async () => {
    const api = mockHistoryApi([S1901M]);
    renderHook(() => useTurnHistory({ ...baseOptions, passcode: 'swordfish' }));
    await waitFor(() => expect(api.calls).toHaveLength(1));
    expect(api.calls[0].headers['X-Passcode']).toBe('swordfish');
  });

  it('fetches a past turn once and serves it from the cache after that', async () => {
    const api = mockHistoryApi([S1901M, F1901M]);
    const { result } = renderHook(() => useTurnHistory(baseOptions));
    await waitFor(() => expect(result.current.entries).toHaveLength(2));

    act(() => result.current.select(0));
    expect(result.current.viewIndex).toBe(0);
    await waitFor(() => expect(result.current.turn?.index).toBe(0));
    expect(recordCalls(api).map((c) => c.url)).toEqual([
      '/api/history/0?game_id=match_1',
    ]);

    act(() => result.current.goLive());
    expect(result.current.turn).toBeNull();
    act(() => result.current.select(0));
    await waitFor(() => expect(result.current.turn?.index).toBe(0));
    expect(recordCalls(api)).toHaveLength(1);
  });

  it('steps back from the live turn to the newest phase, and forward to live again', async () => {
    mockHistoryApi([S1901M, F1901M, W1901A]);
    const { result } = renderHook(() => useTurnHistory(baseOptions));
    await waitFor(() => expect(result.current.entries).toHaveLength(3));

    act(() => result.current.step(-1));
    expect(result.current.viewIndex).toBe(2);
    act(() => result.current.step(-1));
    expect(result.current.viewIndex).toBe(1);
    act(() => result.current.step(1));
    act(() => result.current.step(1));
    expect(result.current.viewIndex).toBeNull();
  });

  it('stays on the oldest phase when stepping back past it', async () => {
    mockHistoryApi([S1901M, F1901M]);
    const { result } = renderHook(() => useTurnHistory(baseOptions));
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    act(() => result.current.select(0));
    act(() => result.current.step(-1));
    expect(result.current.viewIndex).toBe(0);
  });

  it('clears the nation filters on returning to the live turn', async () => {
    mockHistoryApi([S1901M]);
    const { result } = renderHook(() => useTurnHistory(baseOptions));
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    act(() => result.current.select(0));
    act(() => result.current.setPowers(['FRANCE', 'GERMANY']));
    expect(result.current.powers).toEqual(['FRANCE', 'GERMANY']);
    act(() => result.current.goLive());
    expect(result.current.powers).toEqual([]);
  });

  it('keeps looking at the same phase when a new one resolves', async () => {
    const api = mockHistoryApi([S1901M, F1901M]);
    const { result, rerender } = renderHook((opts) => useTurnHistory(opts), {
      initialProps: baseOptions,
    });
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    act(() => result.current.select(1));
    await waitFor(() => expect(result.current.turn?.season).toBe('Fall'));

    api.list = [S1901M, F1901M, W1901A];
    rerender({ ...baseOptions, liveTurnKey: 'Spring 1902 Movement (2)' });
    await waitFor(() => expect(result.current.entries).toHaveLength(3));
    expect(result.current.viewIndex).toBe(1);
    expect(result.current.turn?.season).toBe('Fall');
  });

  it('finds the viewed phase again when a rollback moves it to another index', async () => {
    const api = mockHistoryApi([S1901M, F1901M, W1901A]);
    const { result, rerender } = renderHook((opts) => useTurnHistory(opts), {
      initialProps: baseOptions,
    });
    await waitFor(() => expect(result.current.entries).toHaveLength(3));
    act(() => result.current.select(1));
    await waitFor(() => expect(result.current.turn?.index).toBe(1));

    // The list now starts at Fall 1901, so the viewed phase sits at index 0.
    api.list = [
      { ...F1901M, index: 0 },
      { ...W1901A, index: 1 },
    ];
    rerender({ ...baseOptions, liveTurnKey: 'Winter 1901 Adjustments' });
    await waitFor(() => expect(result.current.viewIndex).toBe(0));
    await waitFor(() => expect(result.current.turn?.season).toBe('Fall'));
  });

  it('goes back to the live turn when the viewed phase is gone', async () => {
    const api = mockHistoryApi([S1901M, F1901M]);
    const { result, rerender } = renderHook((opts) => useTurnHistory(opts), {
      initialProps: baseOptions,
    });
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    act(() => result.current.select(1));
    act(() => result.current.setPowers(['ENGLAND']));
    await waitFor(() => expect(result.current.turn?.index).toBe(1));

    api.list = [S1901M];
    rerender({ ...baseOptions, liveTurnKey: 'Fall 1901 Movement' });
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    expect(result.current.viewIndex).toBeNull();
    expect(result.current.powers).toEqual([]);
  });

  it('goes back to the live turn when a past turn fails to load', async () => {
    const api = mockHistoryApi([S1901M]);
    const { result } = renderHook(() => useTurnHistory(baseOptions));
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    api.failRecord = true;
    act(() => result.current.select(0));
    await waitFor(() => expect(result.current.viewIndex).toBeNull());
    expect(result.current.turn).toBeNull();
  });

  it('opens another game on its live turn', async () => {
    const api = mockHistoryApi([S1901M, F1901M]);
    const { result, rerender } = renderHook((opts) => useTurnHistory(opts), {
      initialProps: baseOptions,
    });
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    act(() => result.current.select(0));
    act(() => result.current.setPowers(['ITALY']));

    rerender({ ...baseOptions, gameId: 'match_2' });
    expect(result.current.viewIndex).toBeNull();
    expect(result.current.powers).toEqual([]);
    await waitFor(() =>
      expect(api.calls.map((c) => c.url)).toContain(
        '/api/history?game_id=match_2',
      ),
    );
  });

  it('does not drop turn to null between historical turns while loading', async () => {
    let resolveTurn1!: (res: Response) => void;
    const turn1Promise = new Promise<Response>((resolve) => {
      resolveTurn1 = resolve;
    });

    mockHistoryApi([S1901M, F1901M]);
    const originalFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.includes('/api/history/1')) {
          return turn1Promise;
        }
        return originalFetch(url, init);
      }),
    );

    const { result } = renderHook(() => useTurnHistory(baseOptions));
    await waitFor(() => expect(result.current.entries).toHaveLength(2));

    // Select turn 0 and wait for it to load
    act(() => result.current.select(0));
    await waitFor(() => expect(result.current.turn?.index).toBe(0));

    // Now select turn 1, whose response is held pending
    act(() => result.current.select(1));
    expect(result.current.viewIndex).toBe(1);
    // Crucial invariant: turn must NOT be null while loading turn 1, preventing live moves flicker
    expect(result.current.turn).not.toBeNull();
    expect(result.current.turn?.index).toBe(0);

    // Resolve turn 1
    await act(async () => {
      resolveTurn1(Response.json(recordFor(F1901M)));
    });

    await waitFor(() => expect(result.current.turn?.index).toBe(1));
  });

  it('serves cached turns synchronously without dropping turn to null', async () => {
    mockHistoryApi([S1901M, F1901M]);
    const { result } = renderHook(() => useTurnHistory(baseOptions));
    await waitFor(() => expect(result.current.entries).toHaveLength(2));

    // Load both turns into cache
    act(() => result.current.select(0));
    await waitFor(() => expect(result.current.turn?.index).toBe(0));

    act(() => result.current.select(1));
    await waitFor(() => expect(result.current.turn?.index).toBe(1));

    // Now switch back to turn 0: must update synchronously without an intermediate null
    act(() => result.current.select(0));
    expect(result.current.viewIndex).toBe(0);
    expect(result.current.turn?.index).toBe(0);

    // Switch back to turn 1: must update synchronously without an intermediate null
    act(() => result.current.select(1));
    expect(result.current.viewIndex).toBe(1);
    expect(result.current.turn?.index).toBe(1);
  });

  it('tracks action filters across same-phase turns and clears on phase change or goLive', async () => {
    mockHistoryApi([S1901M, F1901M, W1901A]);
    const { result } = renderHook(() => useTurnHistory(baseOptions));
    await waitFor(() => expect(result.current.entries).toHaveLength(3));

    act(() => {
      result.current.select(0);
      result.current.setPowers(['FRANCE']);
      result.current.setActions(['MOVE', 'SUPPORT']);
    });
    expect(result.current.powers).toEqual(['FRANCE']);
    expect(result.current.actions).toEqual(['MOVE', 'SUPPORT']);

    // Stepping into another Movement turn keeps both powers and actions.
    act(() => result.current.select(1));
    expect(result.current.powers).toEqual(['FRANCE']);
    expect(result.current.actions).toEqual(['MOVE', 'SUPPORT']);

    // Stepping into Adjustments clears Movement actions while keeping powers.
    act(() => result.current.select(2));
    expect(result.current.powers).toEqual(['FRANCE']);
    expect(result.current.actions).toEqual([]);

    act(() => result.current.setActions(['BUILD']));
    expect(result.current.actions).toEqual(['BUILD']);

    act(() => result.current.goLive());
    expect(result.current.powers).toEqual([]);
    expect(result.current.actions).toEqual([]);
  });

  it('appends hypothetical turns from sandboxGameId and fetches records from the matching game', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost');
      const gid = url.searchParams.get('game_id');
      if (url.pathname === '/api/history') {
        if (gid === 'sbx_1') {
          return Response.json([
            { index: 0, season: 'Fall', year: 1901, phase: 'Movement' },
            { index: 1, season: 'Winter', year: 1901, phase: 'Adjustments' },
          ]);
        }
        return Response.json([S1901M]);
      }
      if (url.pathname === '/api/history/0' && gid === 'match_1') {
        return Response.json(recordFor(S1901M));
      }
      if (url.pathname === '/api/history/1' && gid === 'sbx_1') {
        return Response.json(recordFor({ ...W1901A, index: 1 }));
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result, rerender } = renderHook(
      (opts: typeof baseOptions & { sandboxGameId?: string | null }) =>
        useTurnHistory(opts),
      {
        initialProps: {
          ...baseOptions,
          sandboxGameId: 'sbx_1' as string | null,
        },
      },
    );

    await waitFor(() => expect(result.current.entries).toHaveLength(3));
    expect(result.current.entries).toEqual([
      { ...S1901M, index: 0, hypothetical: false },
      { ...F1901M, index: 1, hypothetical: true },
      { ...W1901A, index: 2, hypothetical: true },
    ]);

    // Selecting the hypothetical turn at combined index 2 fetches /history/1 from sbx_1.
    act(() => result.current.select(2));
    await waitFor(() => expect(result.current.turn?.index).toBe(2));
    expect(result.current.turn?.hypothetical).toBe(true);
    expect(result.current.turn?.phase).toBe('Adjustments');
    expect(result.current.viewedSourceIndex).toBe(1);

    // Selecting the real turn at combined index 0 fetches /history/0 from game_1.
    act(() => result.current.select(0));
    await waitFor(() => expect(result.current.turn?.index).toBe(0));
    expect(result.current.turn?.hypothetical).toBe(false);
    expect(result.current.viewedSourceIndex).toBe(0);

    // Exiting Hypothetical Mode drops the hypothetical turns.
    rerender({ ...baseOptions, sandboxGameId: null });
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    expect(result.current.entries[0]?.hypothetical).toBe(false);
  });
});
