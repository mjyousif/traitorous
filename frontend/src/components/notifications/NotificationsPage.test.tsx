// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notificationStore } from '../../lib/notificationStore';
import type { AuthUser } from '../../types/diplomacy';
import type {
  AppNotification,
  NotificationFeed,
} from '../../types/notifications';
import { NotificationsPage } from './NotificationsPage';

const apiFetch = vi.fn();
vi.mock('../../lib/api', async (orig) => {
  const actual = await orig<typeof import('../../lib/api')>();
  return { ...actual, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});

const ALICE: AuthUser = {
  id: 'alice',
  email: 'alice@example.test',
  displayName: 'Alice',
};

const ORDERS: AppNotification = {
  id: 'n1',
  game_id: 'mp_1',
  kind: 'orders_due',
  turn: 'Fall 1901 Movement',
  game_name: 'Friday Night',
  power_name: 'French Republic',
  deadline: null,
  winner_name: null,
  created_at: new Date().toISOString(),
  read: false,
};
const OVER: AppNotification = {
  ...ORDERS,
  id: 'n2',
  game_id: 'mp_2',
  kind: 'game_over',
  game_name: 'Old War',
  winner_name: 'German Empire',
  read: true,
};

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 });
}

/** A server holding `feed`; marking read reads every notice in it. */
function serve(feed: NotificationFeed) {
  let current = feed;
  apiFetch.mockImplementation((path: string) => {
    if (path === '/notifications/read') {
      current = {
        ...current,
        notifications: current.notifications.map((n) => ({ ...n, read: true })),
        unread_count: 0,
        unread_game_ids: [],
      };
    }
    if (path === '/notifications') return Promise.resolve(json(current));
    return Promise.resolve(
      json({
        unread_count: current.unread_count,
        unread_game_ids: current.unread_game_ids,
      }),
    );
  });
}

function renderPage(user: AuthUser | null = ALICE) {
  const props = {
    user,
    onBackToLobby: vi.fn(),
    onOpenAuth: vi.fn(),
    onOpenGame: vi.fn(),
  };
  render(<NotificationsPage {...props} />);
  return props;
}

describe('NotificationsPage', () => {
  beforeEach(() => {
    notificationStore.reset();
    apiFetch.mockReset();
    act(() => notificationStore.setAccount('alice'));
  });

  it('lists notices newest first, unread ones marked', async () => {
    serve({
      notifications: [ORDERS, OVER],
      unread_count: 1,
      unread_game_ids: ['mp_1'],
      has_more: false,
    });
    renderPage();
    const rows = await screen.findAllByTestId('notification-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Friday Night: Fall 1901 orders due');
    expect(rows[0]).toHaveAttribute('data-unread', 'true');
    expect(rows[1]).toHaveTextContent('German Empire has won');
    expect(rows[1]).not.toHaveAttribute('data-unread');
    expect(notificationStore.getState().unreadCount).toBe(1);
  });

  it('marks a notice read and opens its match when clicked', async () => {
    serve({
      notifications: [ORDERS],
      unread_count: 1,
      unread_game_ids: ['mp_1'],
      has_more: false,
    });
    const props = renderPage();
    await userEvent.click(await screen.findByTestId('notification-row'));
    expect(props.onOpenGame).toHaveBeenCalledWith('mp_1');
    expect(apiFetch).toHaveBeenCalledWith('/notifications/read', {
      method: 'POST',
      json: { ids: ['n1'] },
    });
  });

  it('marks everything read', async () => {
    serve({
      notifications: [ORDERS],
      unread_count: 1,
      unread_game_ids: ['mp_1'],
      has_more: false,
    });
    renderPage();
    await screen.findByTestId('notification-row');
    await userEvent.click(screen.getByTestId('notifications-mark-all-read'));
    expect(apiFetch).toHaveBeenCalledWith('/notifications/read', {
      method: 'POST',
      json: { all: true },
    });
    await waitFor(() =>
      expect(screen.getByTestId('notification-row')).not.toHaveAttribute(
        'data-unread',
      ),
    );
    expect(screen.getByTestId('notifications-mark-all-read')).toBeDisabled();
  });

  it('says so when there is nothing yet', async () => {
    serve({
      notifications: [],
      unread_count: 0,
      unread_game_ids: [],
      has_more: false,
    });
    renderPage();
    expect(await screen.findByTestId('notifications-empty')).toBeVisible();
  });

  it('asks a signed-out visitor to sign in and fetches nothing', async () => {
    act(() => notificationStore.setAccount(null));
    const props = renderPage(null);
    await userEvent.click(screen.getByRole('button', { name: /Sign In/ }));
    expect(props.onOpenAuth).toHaveBeenCalled();
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
