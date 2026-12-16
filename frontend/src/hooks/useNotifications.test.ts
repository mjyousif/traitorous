// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notificationStore } from '../lib/notificationStore';
import type { AuthUser } from '../types/diplomacy';
import type { ViewMode } from '../utils/viewMode';
import { useNotificationSync } from './useNotifications';

const apiFetch = vi.fn();
vi.mock('../lib/api', async (orig) => {
  const actual = await orig<typeof import('../lib/api')>();
  return { ...actual, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});

const ALICE: AuthUser = {
  id: 'alice',
  email: 'alice@example.test',
  displayName: 'Alice',
};

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 });
}

function reads() {
  return apiFetch.mock.calls.filter(([path]) => path === '/notifications/read');
}

describe('useNotificationSync', () => {
  beforeEach(() => {
    notificationStore.reset();
    apiFetch.mockReset();
    apiFetch.mockImplementation((path: string) =>
      Promise.resolve(
        json(
          path === '/notifications/read'
            ? { unread_count: 1, unread_game_ids: ['mp_2'] }
            : { unread_count: 2, unread_game_ids: ['mp_1', 'mp_2'] },
        ),
      ),
    );
  });

  it('fetches the count on sign-in and forgets it on sign-out', async () => {
    const { rerender } = renderHook(
      ({ user }: { user: AuthUser | null }) =>
        useNotificationSync({
          authUser: user,
          viewMode: 'lobby',
          activeGameId: '',
        }),
      { initialProps: { user: ALICE as AuthUser | null } },
    );
    await waitFor(() =>
      expect(notificationStore.getState().unreadCount).toBe(2),
    );
    rerender({ user: null });
    expect(notificationStore.getState()).toEqual({
      account: null,
      unreadCount: 0,
      unreadGameIds: [],
    });
  });

  it('marks the notices of the match on screen read, and no other', async () => {
    const { rerender } = renderHook(
      ({ viewMode, gameId }: { viewMode: ViewMode; gameId: string }) =>
        useNotificationSync({
          authUser: ALICE,
          viewMode,
          activeGameId: gameId,
        }),
      { initialProps: { viewMode: 'lobby' as ViewMode, gameId: 'mp_1' } },
    );
    await waitFor(() =>
      expect(notificationStore.getState().unreadCount).toBe(2),
    );
    expect(reads()).toEqual([]);

    rerender({ viewMode: 'multiplayer', gameId: 'mp_1' });
    await waitFor(() =>
      expect(reads()).toEqual([
        ['/notifications/read', { method: 'POST', json: { game_id: 'mp_1' } }],
      ]),
    );
    await waitFor(() =>
      expect(notificationStore.getState().unreadGameIds).toEqual(['mp_2']),
    );
  });

  it('waits for a background tab to come into view before marking', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    renderHook(() =>
      useNotificationSync({
        authUser: ALICE,
        viewMode: 'multiplayer',
        activeGameId: 'mp_1',
      }),
    );
    await waitFor(() =>
      expect(notificationStore.getState().unreadCount).toBe(2),
    );
    expect(reads()).toEqual([]);

    hidden.mockReturnValue(false);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(reads()).toHaveLength(1));
    hidden.mockRestore();
  });
});
