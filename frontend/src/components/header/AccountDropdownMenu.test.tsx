// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notificationStore } from '../../lib/notificationStore';
import { loadOwnAvatarUrl } from '../../lib/portraits';
import type { AuthUser } from '../../types/diplomacy';
import {
  AccountDropdownMenu,
  type AccountDropdownMenuProps,
} from './AccountDropdownMenu';

vi.mock('../../lib/portraits', () => ({
  loadOwnAvatarUrl: vi.fn(),
}));

vi.mock('../../lib/notificationStore', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../lib/notificationStore')>();
  return {
    ...actual,
    loadNotificationFeed: vi.fn(async () => ({
      feed: {
        notifications: [],
        unread_count: 0,
        has_more: false,
      },
      error: null,
    })),
  };
});

beforeEach(() => {
  vi.mocked(loadOwnAvatarUrl).mockResolvedValue(null);
});

const ALICE: AuthUser = {
  id: 'user-alice',
  email: 'alice@example.test',
  displayName: 'AliceHandle',
  fullName: 'Alice Wonderland',
};

function renderMenu(overrides: Partial<AccountDropdownMenuProps> = {}) {
  const props: AccountDropdownMenuProps = {
    authUser: ALICE,
    onSignIn: vi.fn(),
    onSignOut: vi.fn(),
    onOpenAccount: vi.fn(),
    onOpenProfile: vi.fn(),
    onOpenDisplaySettings: vi.fn(),
    ...overrides,
  };
  const view = render(<AccountDropdownMenu {...props} />);
  return { ...view, props };
}

describe('AccountDropdownMenu: profile header and structure', () => {
  it('shows distinct name, username, and email first in the dropdown', async () => {
    renderMenu();
    expect(screen.queryByTestId('account-menu-panel')).not.toBeInTheDocument();

    await userEvent.click(screen.getByTestId('account-menu-trigger'));
    const panel = screen.getByTestId('account-menu-panel');
    expect(panel).toBeInTheDocument();

    expect(screen.getByTestId('account-menu-name')).toHaveTextContent(
      'Alice Wonderland',
    );
    expect(screen.getByTestId('account-menu-username')).toHaveTextContent(
      '@AliceHandle',
    );
    expect(screen.getByTestId('account-menu-email')).toHaveTextContent(
      'alice@example.test',
    );

    // Order of sections: Profile (clickable) -> Account Settings -> Display Settings -> Sign Out
    const profile = screen.getByTestId('account-menu-profile');
    const displayBtn = screen.getByTestId('account-menu-display-settings');
    const accountSettingsBtn = screen.getByTestId(
      'account-menu-account-settings',
    );
    const signOutBtn = screen.getByTestId('account-menu-signout');

    // Removed/moved options must not be rendered
    expect(
      screen.queryByTestId('account-menu-my-profile'),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('account-menu-stats')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('account-menu-privacy'),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('account-menu-terms')).not.toBeInTheDocument();
    expect(screen.queryByTestId('account-menu-studio')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('account-menu-change-game'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('account-menu-edit-username'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId('account-menu-notifications'),
    ).toBeInTheDocument();
    expect(accountSettingsBtn).toHaveTextContent('Account Settings');

    expect(
      profile.compareDocumentPosition(accountSettingsBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      accountSettingsBtn.compareDocumentPosition(displayBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      displayBtn.compareDocumentPosition(signOutBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('shows initials fallback when no avatar is set and renders the portrait image when loaded', async () => {
    vi.mocked(loadOwnAvatarUrl).mockResolvedValueOnce(null);
    renderMenu();
    await userEvent.click(screen.getByTestId('account-menu-trigger'));
    expect(
      screen.getByTestId('account-menu-avatar-initials'),
    ).toHaveTextContent('AW');
    expect(
      screen.queryByTestId('account-menu-avatar-img'),
    ).not.toBeInTheDocument();

    vi.mocked(loadOwnAvatarUrl).mockResolvedValueOnce('/portraits/foch.jpg');
    await userEvent.click(screen.getByTestId('account-menu-trigger'));
    await userEvent.click(screen.getByTestId('account-menu-trigger'));
    const img = await screen.findByTestId('account-menu-avatar-img');
    expect(img).toHaveAttribute('src', '/portraits/foch.jpg');
  });

  it('does not duplicate the username when fullName is absent or matches displayName and opens Account Settings from menu', async () => {
    const { props, rerender } = renderMenu({
      authUser: {
        id: 'user-bob',
        email: 'bob@example.test',
        displayName: 'Bob',
      },
    });
    await userEvent.click(screen.getByTestId('account-menu-trigger'));
    expect(screen.queryByTestId('account-menu-name')).not.toBeInTheDocument();
    expect(screen.getByTestId('account-menu-username')).toHaveTextContent(
      '@Bob',
    );
    expect(screen.getByTestId('account-menu-email')).toHaveTextContent(
      'bob@example.test',
    );

    rerender(
      <AccountDropdownMenu
        {...props}
        authUser={{
          id: 'user-bob',
          email: 'bob@example.test',
          displayName: 'Bob',
          fullName: 'Bob',
        }}
      />,
    );
    expect(screen.queryByTestId('account-menu-name')).not.toBeInTheDocument();

    await userEvent.click(screen.getByTestId('account-menu-account-settings'));
    expect(props.onOpenAccount).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('account-menu-panel')).not.toBeInTheDocument();
  });

  it('shows an icon-only trigger for guests and Sign In / Register when signed out', async () => {
    const { props } = renderMenu({ authUser: null });
    const trigger = screen.getByTestId('account-menu-trigger');
    expect(trigger).toHaveTextContent('');
    expect(trigger).toHaveAttribute('aria-label', 'Guest menu');
    await userEvent.click(trigger);
    expect(screen.getByTestId('account-menu-name')).toHaveTextContent(
      'Guest Mode',
    );
    expect(
      screen.queryByTestId('account-menu-account-settings'),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('account-menu-signin'));
    expect(props.onSignIn).toHaveBeenCalledTimes(1);
    expect(props.onSignOut).not.toHaveBeenCalled();
  });

  it('signs out from the bottom button and closes the menu', async () => {
    const { props } = renderMenu();
    await userEvent.click(screen.getByTestId('account-menu-trigger'));
    await userEvent.click(screen.getByTestId('account-menu-signout'));
    expect(props.onSignOut).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('account-menu-panel')).not.toBeInTheDocument();
  });

  it('opens profile when clicking the profile header for signed-in users and does not for guests', async () => {
    const { props, rerender } = renderMenu();
    await userEvent.click(screen.getByTestId('account-menu-trigger'));
    const profileBtn = screen.getByTestId('account-menu-profile');
    expect(profileBtn.tagName).toBe('BUTTON');
    await userEvent.click(profileBtn);
    expect(props.onOpenProfile).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('account-menu-panel')).not.toBeInTheDocument();

    rerender(<AccountDropdownMenu {...props} authUser={null} />);
    await userEvent.click(screen.getByTestId('account-menu-trigger'));
    const guestProfile = screen.getByTestId('account-menu-profile');
    expect(guestProfile.tagName).toBe('DIV');
    expect(
      screen.queryByTestId('account-menu-avatar-initials'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('account-menu-avatar-img'),
    ).not.toBeInTheDocument();
    await userEvent.click(guestProfile);
    expect(props.onOpenProfile).toHaveBeenCalledTimes(1);
  });
});

describe('AccountDropdownMenu: Display Settings action', () => {
  it('opens the modal on click and closes the menu', async () => {
    const { props } = renderMenu();
    await userEvent.click(screen.getByTestId('account-menu-trigger'));
    await userEvent.click(screen.getByTestId('account-menu-display-settings'));

    expect(props.onOpenDisplaySettings).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('account-menu-panel')).not.toBeInTheDocument();
  });

  it('shows Notifications with unread badge for signed-in users and opens inline view', async () => {
    notificationStore.setAccount(ALICE.id);
    notificationStore.syncCount(ALICE.id, {
      unread_count: 3,
      unread_game_ids: ['mp_1'],
    });
    renderMenu();
    await userEvent.click(screen.getByTestId('account-menu-trigger'));
    expect(
      screen.getByTestId('account-menu-notifications-count'),
    ).toHaveTextContent('3');
    await userEvent.click(screen.getByTestId('account-menu-notifications'));
    expect(
      screen.getByTestId('account-menu-notifications-panel'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('account-menu-back'));
    expect(
      screen.getByTestId('account-menu-notifications'),
    ).toBeInTheDocument();
    notificationStore.reset();
  });

  it('closes on Escape and returns focus to trigger', async () => {
    renderMenu();
    const trigger = screen.getByTestId('account-menu-trigger');
    await userEvent.click(trigger);
    expect(screen.getByTestId('account-menu-panel')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('account-menu-panel')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
