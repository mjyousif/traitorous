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
const BOB: AuthUser = {
  id: 'bob',
  email: 'bob@example.test',
  displayName: 'Bob',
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

  it('reloads and clears previous notices when switching accounts with the same unread count', async () => {
    const aliceNotice: AppNotification = {
      ...ORDERS,
      id: 'n_alice',
      game_name: 'Alice Secret Match',
      read: true,
    };
    const bobNotice: AppNotification = {
      ...ORDERS,
      id: 'n_bob',
      game_name: 'Bob Match',
      read: true,
    };
    apiFetch.mockResolvedValueOnce(
      json({
        notifications: [aliceNotice],
        unread_count: 0,
        unread_game_ids: [],
        has_more: false,
      }),
    );

    const { rerender } = render(
      <NotificationsPage
        user={ALICE}
        onBackToLobby={vi.fn()}
        onOpenAuth={vi.fn()}
        onOpenGame={vi.fn()}
      />,
    );

    expect(await screen.findByTestId('notification-row')).toHaveTextContent(
      'Alice Secret Match',
    );

    apiFetch.mockResolvedValueOnce(
      json({
        notifications: [bobNotice],
        unread_count: 0,
        unread_game_ids: [],
        has_more: false,
      }),
    );

    act(() => notificationStore.setAccount('bob'));
    rerender(
      <NotificationsPage
        user={BOB}
        onBackToLobby={vi.fn()}
        onOpenAuth={vi.fn()}
        onOpenGame={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Alice Secret Match/)).not.toBeInTheDocument();
    expect(await screen.findByTestId('notification-row')).toHaveTextContent(
      'Bob Match',
    );
  });

  it('ignores an in-flight feed response from the previous account after switching', async () => {
    let resolveAlice!: (res: Response) => void;
    apiFetch.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveAlice = resolve;
        }),
    );

    const { rerender } = render(
      <NotificationsPage
        user={ALICE}
        onBackToLobby={vi.fn()}
        onOpenAuth={vi.fn()}
        onOpenGame={vi.fn()}
      />,
    );

    apiFetch.mockResolvedValueOnce(
      json({
        notifications: [],
        unread_count: 0,
        unread_game_ids: [],
        has_more: false,
      }),
    );

    act(() => notificationStore.setAccount('bob'));
    rerender(
      <NotificationsPage
        user={BOB}
        onBackToLobby={vi.fn()}
        onOpenAuth={vi.fn()}
        onOpenGame={vi.fn()}
      />,
    );

    expect(await screen.findByTestId('notifications-empty')).toBeVisible();

    await act(async () => {
      resolveAlice(
        json({
          notifications: [{ ...ORDERS, game_name: 'Alice Stale Match' }],
          unread_count: 1,
          unread_game_ids: ['mp_1'],
          has_more: false,
        }),
      );
      await Promise.resolve();
    });

    expect(screen.queryByText(/Alice Stale Match/)).not.toBeInTheDocument();
    expect(screen.getByTestId('notifications-empty')).toBeVisible();
    expect(notificationStore.getState().account).toBe('bob');
    expect(notificationStore.getState().unreadCount).toBe(0);
  });

  it('makes Show older usable again when a reload overtakes an older page still loading', async () => {
    const page1: NotificationFeed = {
      notifications: [ORDERS],
      unread_count: 1,
      unread_game_ids: ['mp_1'],
      has_more: true,
    };
    const olderNotice: AppNotification = {
      ...OVER,
      id: 'n_stale_older',
      game_name: 'Stale Older Match',
    };
    const newerNotice: AppNotification = { ...ORDERS, read: true };
    let resolveOlder!: (res: Response) => void;
    let resolveReload!: (res: Response) => void;
    let zeroOffsetCalls = 0;
    apiFetch.mockImplementation(
      (path: string, init?: { query?: { offset?: number } }) => {
        if (path !== '/notifications') return Promise.resolve(json({}));
        const offset = init?.query?.offset ?? 0;
        if (offset === 1) {
          return new Promise<Response>((resolve) => {
            resolveOlder = resolve;
          });
        }
        zeroOffsetCalls += 1;
        if (zeroOffsetCalls === 1) return Promise.resolve(json(page1));
        return new Promise<Response>((resolve) => {
          resolveReload = resolve;
        });
      },
    );

    renderPage();
    await userEvent.click(await screen.findByTestId('notifications-load-more'));
    expect(screen.getByTestId('notifications-load-more')).toBeDisabled();

    // The unread count changes while the older page is still on its way.
    act(() =>
      notificationStore.syncCount('alice', {
        unread_count: 0,
        unread_game_ids: [],
      } as never),
    );
    await waitFor(() => expect(zeroOffsetCalls).toBe(2));

    await act(async () => {
      resolveReload(
        json({
          notifications: [newerNotice],
          unread_count: 0,
          unread_game_ids: [],
          has_more: true,
        }),
      );
    });
    await act(async () => {
      resolveOlder(
        json({
          notifications: [olderNotice],
          unread_count: 0,
          unread_game_ids: [],
          has_more: false,
        }),
      );
    });

    const button = await screen.findByTestId('notifications-load-more');
    await waitFor(() => expect(button).toBeEnabled());
    expect(button).toHaveTextContent('Show older');
    expect(screen.queryByText(/Stale Older Match/)).not.toBeInTheDocument();
    expect(screen.getAllByTestId('notification-row')).toHaveLength(1);
  });
});
