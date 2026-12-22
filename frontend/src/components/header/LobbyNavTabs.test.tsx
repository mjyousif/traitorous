// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LobbyNavTabs } from './LobbyNavTabs';

describe('LobbyNavTabs', () => {
  it('renders Profile (username), Games, Sandboxes, Statistics, and optionally Map Studio', async () => {
    const user = userEvent.setup();
    const onSelectTab = vi.fn();
    const { rerender } = render(
      <LobbyNavTabs
        activeTab="games"
        profileLabel="Metternich"
        sandboxCount={2}
        showStudio={false}
        onSelectTab={onSelectTab}
      />,
    );

    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual(['My Games', 'Sandboxes', 'Metternich']);

    expect(screen.getByTestId('lobby-tab-games')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('lobby-tab-sandboxes')).toHaveTextContent(
      'Sandboxes',
    );
    expect(screen.queryByTestId('lobby-tab-stats')).toBeNull();
    expect(screen.queryByTestId('lobby-tab-studio')).toBeNull();
    expect(screen.queryByTestId('lobby-tab-join')).toBeNull();
    expect(screen.queryByTestId('lobby-tab-host')).toBeNull();

    await user.click(screen.getByTestId('lobby-tab-profile'));
    expect(onSelectTab).toHaveBeenCalledWith('profile');

    await user.click(screen.getByTestId('lobby-tab-sandboxes'));
    expect(onSelectTab).toHaveBeenCalledWith('sandboxes');

    rerender(
      <LobbyNavTabs
        activeTab="studio"
        profileLabel={null}
        sandboxCount={0}
        showStudio={true}
        onSelectTab={onSelectTab}
      />,
    );

    expect(screen.queryByTestId('lobby-tab-profile')).toBeNull();
    expect(screen.getByTestId('lobby-tab-studio')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('lobby-tab-games')).toHaveTextContent('Games');
    await user.click(screen.getByTestId('lobby-tab-games'));
    expect(onSelectTab).toHaveBeenCalledWith('games');

    rerender(
      <LobbyNavTabs
        activeTab="join"
        profileLabel="Metternich"
        showStudio={false}
        onSelectTab={onSelectTab}
      />,
    );
    expect(screen.getByTestId('lobby-tab-games')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('lobby-tab-games')).toHaveAttribute(
      'data-active',
      'true',
    );
    expect(screen.getByTestId('lobby-tab-games')).toHaveTextContent(
      'Join Game',
    );

    rerender(
      <LobbyNavTabs
        activeTab="host"
        profileLabel="Metternich"
        showStudio={false}
        onSelectTab={onSelectTab}
      />,
    );
    expect(screen.getByTestId('lobby-tab-games')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('lobby-tab-games')).toHaveTextContent(
      'Host Game',
    );

    const gamesBtn = screen.getByTestId('lobby-tab-games');
    fireEvent.mouseEnter(gamesBtn.parentElement!);
    expect(screen.getByTestId('lobby-games-dropdown')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('lobby-games-menu-join'));
    expect(onSelectTab).toHaveBeenCalledWith('join');
    expect(screen.queryByTestId('lobby-games-dropdown')).toBeNull();

    fireEvent.mouseEnter(gamesBtn.parentElement!);
    fireEvent.click(screen.getByTestId('lobby-games-menu-host'));
    expect(onSelectTab).toHaveBeenCalledWith('host');

    fireEvent.mouseEnter(gamesBtn.parentElement!);
    fireEvent.click(screen.getByTestId('lobby-games-menu-my-games'));
    expect(onSelectTab).toHaveBeenCalledWith('games');
  });

  it('opens the user hover dropdown with Profile, Stats, Account Settings, and Display Settings', () => {
    const onSelectTab = vi.fn();
    const onOpenAccount = vi.fn();
    const onOpenDisplaySettings = vi.fn();
    render(
      <LobbyNavTabs
        activeTab="games"
        profileLabel="Metternich"
        showStudio={false}
        onSelectTab={onSelectTab}
        onOpenAccount={onOpenAccount}
        onOpenDisplaySettings={onOpenDisplaySettings}
      />,
    );

    const profileBtn = screen.getByTestId('lobby-tab-profile');
    fireEvent.mouseEnter(profileBtn.parentElement!);
    expect(screen.getByTestId('lobby-profile-dropdown')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('lobby-profile-menu-profile'));
    expect(onSelectTab).toHaveBeenCalledWith('profile');
    expect(screen.queryByTestId('lobby-profile-dropdown')).toBeNull();

    fireEvent.mouseEnter(profileBtn.parentElement!);
    fireEvent.click(screen.getByTestId('lobby-profile-menu-stats'));
    expect(onSelectTab).toHaveBeenCalledWith('stats');

    fireEvent.mouseEnter(profileBtn.parentElement!);
    fireEvent.click(screen.getByTestId('lobby-profile-menu-account'));
    expect(onOpenAccount).toHaveBeenCalledTimes(1);

    fireEvent.mouseEnter(profileBtn.parentElement!);
    fireEvent.click(screen.getByTestId('lobby-profile-menu-display'));
    expect(onOpenDisplaySettings).toHaveBeenCalledTimes(1);
  });
});
