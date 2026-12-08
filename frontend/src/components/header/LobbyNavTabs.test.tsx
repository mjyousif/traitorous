// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LobbyNavTabs } from './LobbyNavTabs';

describe('LobbyNavTabs', () => {
  it('renders Games, Sandboxes, Join, Host, and optionally Map Studio', async () => {
    const user = userEvent.setup();
    const onSelectTab = vi.fn();
    const { rerender } = render(
      <LobbyNavTabs
        activeTab="games"
        sandboxCount={2}
        showStudio={false}
        onSelectTab={onSelectTab}
      />,
    );

    expect(screen.getByTestId('lobby-tab-games')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('lobby-tab-sandboxes')).toHaveTextContent('2');
    expect(screen.queryByTestId('lobby-tab-studio')).toBeNull();

    await user.click(screen.getByTestId('lobby-tab-host'));
    expect(onSelectTab).toHaveBeenCalledWith('host');

    rerender(
      <LobbyNavTabs
        activeTab="studio"
        sandboxCount={0}
        showStudio={true}
        onSelectTab={onSelectTab}
      />,
    );

    expect(screen.getByTestId('lobby-tab-studio')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.click(screen.getByTestId('lobby-tab-join'));
    expect(onSelectTab).toHaveBeenCalledWith('join');
  });
});
