// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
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
    expect(tabs).toEqual(['Games', 'Sandboxes', 'Stats', 'Metternich']);

    expect(screen.getByTestId('lobby-tab-games')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('lobby-tab-sandboxes')).toHaveTextContent(
      'Sandboxes',
    );
    expect(screen.queryByTestId('lobby-tab-studio')).toBeNull();
    expect(screen.queryByTestId('lobby-tab-join')).toBeNull();
    expect(screen.queryByTestId('lobby-tab-host')).toBeNull();

    await user.click(screen.getByTestId('lobby-tab-profile'));
    expect(onSelectTab).toHaveBeenCalledWith('profile');

    await user.click(screen.getByTestId('lobby-tab-sandboxes'));
    expect(onSelectTab).toHaveBeenCalledWith('sandboxes');

    await user.click(screen.getByTestId('lobby-tab-stats'));
    expect(onSelectTab).toHaveBeenCalledWith('stats');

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
    await user.click(screen.getByTestId('lobby-tab-games'));
    expect(onSelectTab).toHaveBeenCalledWith('games');
  });
});
