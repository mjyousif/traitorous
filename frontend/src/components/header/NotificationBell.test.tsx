// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notificationStore } from '../../lib/notificationStore';
import { NotificationBell } from './NotificationBell';

function setCount(unread: number) {
  act(() => {
    notificationStore.setAccount('alice');
    notificationStore.syncCount('alice', {
      unread_count: unread,
      unread_game_ids: [],
    });
  });
}

describe('NotificationBell', () => {
  beforeEach(() => notificationStore.reset());

  it('shows no count when nothing is unread', () => {
    render(<NotificationBell onOpen={vi.fn()} />);
    setCount(0);
    expect(
      screen.queryByTestId('notification-bell-count'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('notification-bell')).toHaveAccessibleName(
      'Notifications, none unread',
    );
  });

  it('counts unread notices and caps the count at 9+', () => {
    render(<NotificationBell onOpen={vi.fn()} />);
    setCount(3);
    expect(screen.getByTestId('notification-bell-count')).toHaveTextContent(
      '3',
    );
    setCount(12);
    expect(screen.getByTestId('notification-bell-count')).toHaveTextContent(
      '9+',
    );
    expect(screen.getByTestId('notification-bell')).toHaveAccessibleName(
      'Notifications, 9+ unread',
    );
  });

  it('opens the notifications page', async () => {
    const onOpen = vi.fn();
    render(<NotificationBell onOpen={onOpen} active />);
    await userEvent.click(screen.getByTestId('notification-bell'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('notification-bell')).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});
