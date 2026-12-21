import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.fn();
vi.mock('./api', async (orig) => {
  const actual = await orig<typeof import('./api')>();
  return { ...actual, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});

import {
  loadNotificationFeed,
  notificationStore,
  REFRESH_SPACING_MS,
} from './notificationStore';

function ok(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 });
}

const COUNT = { unread_count: 2, unread_game_ids: ['mp_a', 'mp_b'] };

describe('notificationStore', () => {
  beforeEach(() => {
    notificationStore.reset();
    apiFetch.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('holds nothing and asks nothing while signed out', async () => {
    await notificationStore.refresh();
    notificationStore.requestRefresh();
    expect(apiFetch).not.toHaveBeenCalled();
    expect(notificationStore.getState().unreadCount).toBe(0);
    expect(await notificationStore.markRead({ all: true })).toMatch(/Sign in/);
  });

  it('fetches the count for the signed-in account', async () => {
    apiFetch.mockResolvedValue(ok(COUNT));
    notificationStore.setAccount('alice');
    await notificationStore.refresh();
    expect(apiFetch).toHaveBeenCalledWith('/notifications/unread');
    expect(notificationStore.getState()).toEqual({
      account: 'alice',
      unreadCount: 2,
      unreadGameIds: ['mp_a', 'mp_b'],
    });
  });

  it('drops an answer that arrives after another account signed in', async () => {
    let answer: (r: Response) => void = () => {};
    apiFetch.mockReturnValue(
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
    );
    notificationStore.setAccount('alice');
    const pending = notificationStore.refresh();
    notificationStore.setAccount('bob');
    answer(ok(COUNT));
    await pending;
    expect(notificationStore.getState()).toEqual({
      account: 'bob',
      unreadCount: 0,
      unreadGameIds: [],
    });
  });

  it('spaces out a burst of refresh requests', async () => {
    vi.useFakeTimers();
    apiFetch.mockResolvedValue(ok(COUNT));
    notificationStore.setAccount('alice');
    notificationStore.requestRefresh();
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 5; i++) notificationStore.requestRefresh();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(REFRESH_SPACING_MS);
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it('marks read and takes the new count from the answer', async () => {
    notificationStore.setAccount('alice');
    apiFetch.mockResolvedValue(
      ok({ unread_count: 1, unread_game_ids: ['mp_b'] }),
    );
    expect(await notificationStore.markRead({ game_id: 'mp_a' })).toBeNull();
    expect(apiFetch).toHaveBeenCalledWith('/notifications/read', {
      method: 'POST',
      json: { game_id: 'mp_a' },
    });
    expect(notificationStore.getState().unreadGameIds).toEqual(['mp_b']);
  });

  it('reports a failed mark-read', async () => {
    notificationStore.setAccount('alice');
    apiFetch.mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Nope.' }), { status: 503 }),
    );
    expect(await notificationStore.markRead({ all: true })).toBe('Nope.');
  });

  it('loads a feed page by offset', async () => {
    apiFetch.mockResolvedValue(
      ok({ ...COUNT, notifications: [], has_more: false }),
    );
    const { feed, error } = await loadNotificationFeed(50);
    expect(error).toBeNull();
    expect(feed?.unread_count).toBe(2);
    expect(apiFetch).toHaveBeenCalledWith('/notifications', {
      query: { offset: 50 },
    });
  });
});
