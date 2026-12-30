// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { MultiplayerGameSummary } from '../../types/diplomacy';
import {
  GameSettingsMenu,
  type GameSettingsMenuProps,
} from './GameSettingsMenu';

const MATCH = {
  game_id: 'mp_1',
  name: 'Imperial Concert',
  is_sandbox: false,
  is_draft: false,
} as MultiplayerGameSummary;

function renderGameSettings(overrides: Partial<GameSettingsMenuProps> = {}) {
  const props: GameSettingsMenuProps = {
    viewMode: 'multiplayer',
    matchSummary: MATCH,
    playerPower: 'FRANCE',
    isGameCreator: false,
    ...overrides,
  };
  const view = render(<GameSettingsMenu {...props} />);
  return { ...view, props };
}

describe('GameSettingsMenu', () => {
  it('shows Game Settings header with country flag beside game name subtext and omits Open in Local Sandbox in multiplayer', async () => {
    renderGameSettings();
    const trigger = screen.getByTestId('game-settings-trigger');
    expect(trigger).toHaveTextContent('');
    expect(trigger).toHaveAttribute('aria-label', 'Game Settings');
    expect(trigger).toHaveAttribute('data-icon', 'crown');
    expect(trigger).toHaveAttribute('data-solo-sandbox', 'false');
    expect(screen.queryByTestId('game-settings-panel')).not.toBeInTheDocument();

    await userEvent.click(trigger);
    expect(
      screen.queryByRole('heading', { name: 'Game Settings' }),
    ).not.toBeInTheDocument();
    const subtitle = screen.getByTestId('game-settings-subtitle');
    expect(subtitle).toHaveTextContent('Imperial Concert');
    expect(within(subtitle).getByTestId('power-flag-france')).toBeVisible();
    const gameType = screen.getByTestId('game-settings-type');
    expect(gameType).toHaveTextContent('Live');
    expect(
      within(gameType).getByTestId('game-settings-type-crown'),
    ).toBeInTheDocument();

    expect(
      screen.queryByTestId('game-settings-solo-sandbox'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('game-settings-save-sandbox'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('game-settings-reset-sandbox'),
    ).not.toBeInTheDocument();
  });

  it('shows Save as Sandbox in multiplayer when onSaveSandbox is provided', async () => {
    const onSaveSandbox = vi.fn();
    renderGameSettings({ onSaveSandbox });
    await userEvent.click(screen.getByTestId('game-settings-trigger'));
    const saveBtn = screen.getByTestId('game-settings-save-sandbox');
    expect(saveBtn).toHaveTextContent('Save as Sandbox');
    await userEvent.click(saveBtn);
    expect(onSaveSandbox).toHaveBeenCalledTimes(1);
  });

  it('shows flask icon, Local sandbox type without game name, and omits Export to Solo Sandbox, Delete Sandbox, and Surrender in Local Sandbox mode', async () => {
    renderGameSettings({
      viewMode: 'sandbox',
      matchSummary: null,
      isGameCreator: true,
      onSurrenderClick: vi.fn(),
      onDeleteSandbox: vi.fn(),
    });
    const trigger = screen.getByTestId('game-settings-trigger');
    expect(trigger).toHaveAttribute('data-icon', 'flask');
    expect(trigger).toHaveAttribute('data-solo-sandbox', 'true');
    await userEvent.click(trigger);
    expect(
      screen.queryByRole('heading', { name: 'Game Settings' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('game-settings-subtitle'),
    ).not.toBeInTheDocument();
    const gameType = screen.getByTestId('game-settings-type');
    expect(gameType).toHaveTextContent('Sandbox');
    expect(
      within(gameType).getByTestId('game-settings-type-flask'),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('game-settings-solo-sandbox'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('game-settings-delete-sandbox'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('game-settings-surrender'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId('game-settings-admin-settings'),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('game-settings-return-previous'),
    ).not.toBeInTheDocument();
  });

  it('treats a saved Solo Sandbox identically to a sandbox with Saved sandbox type and Save as New Sandbox', async () => {
    const onSaveSandbox = vi.fn();
    const onResetSandbox = vi.fn();
    const onDeleteSandbox = vi.fn();
    renderGameSettings({
      viewMode: 'sandbox',
      matchSummary: {
        game_id: 'sbx_saved_1',
        name: 'Balkans Study',
        is_sandbox: true,
        is_draft: false,
      } as MultiplayerGameSummary,
      isGameCreator: true,
      onSaveSandbox,
      onResetSandbox,
      onDeleteSandbox,
    });
    const trigger = screen.getByTestId('game-settings-trigger');
    expect(trigger).toHaveAttribute('data-icon', 'flask');
    expect(trigger).toHaveAttribute('data-solo-sandbox', 'true');

    await userEvent.click(trigger);
    expect(screen.getByTestId('game-settings-subtitle')).toHaveTextContent(
      'Balkans Study',
    );
    const gameType = screen.getByTestId('game-settings-type');
    expect(gameType).toHaveTextContent('Sandbox');
    expect(
      within(gameType).getByTestId('game-settings-type-flask'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('power-flag-france')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('game-settings-solo-sandbox'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId('game-settings-admin-settings'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('game-settings-save-sandbox')).toHaveTextContent(
      'Save as New Sandbox',
    );
    const resetBtn = screen.getByTestId('game-settings-reset-sandbox');
    const deleteBtn = screen.getByTestId('game-settings-delete-sandbox');
    expect(deleteBtn).toHaveTextContent('Delete Sandbox');
    expect(
      resetBtn.compareDocumentPosition(deleteBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await userEvent.click(deleteBtn);
    expect(onDeleteSandbox).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('game-settings-panel')).not.toBeInTheDocument();
  });

  it('shows Save Sandbox, Reset Sandbox, and Return to Previous Game below Administrator in local Solo Sandbox without Delete Sandbox', async () => {
    const onSaveSandbox = vi.fn();
    const onResetSandbox = vi.fn();
    const onDeleteSandbox = vi.fn();
    const onReturnToPreviousGame = vi.fn();
    renderGameSettings({
      viewMode: 'sandbox',
      matchSummary: null,
      isGameCreator: true,
      onSaveSandbox,
      onResetSandbox,
      onDeleteSandbox,
      onReturnToPreviousGame,
    });
    await userEvent.click(screen.getByTestId('game-settings-trigger'));
    const adminBtn = screen.getByTestId('game-settings-admin-settings');
    const saveBtn = screen.getByTestId('game-settings-save-sandbox');
    const resetBtn = screen.getByTestId('game-settings-reset-sandbox');
    const returnBtn = screen.getByTestId('game-settings-return-previous');
    expect(saveBtn).toHaveTextContent('Save Sandbox');
    expect(resetBtn).toHaveTextContent('Reset Sandbox');
    expect(
      screen.queryByTestId('game-settings-delete-sandbox'),
    ).not.toBeInTheDocument();
    expect(returnBtn).toHaveTextContent('Return to Previous Game');
    expect(
      adminBtn.compareDocumentPosition(saveBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      saveBtn.compareDocumentPosition(resetBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      resetBtn.compareDocumentPosition(returnBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await userEvent.click(saveBtn);
    expect(onSaveSandbox).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('game-settings-panel')).not.toBeInTheDocument();

    await userEvent.click(screen.getByTestId('game-settings-trigger'));
    await userEvent.click(screen.getByTestId('game-settings-reset-sandbox'));
    expect(onResetSandbox).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('game-settings-panel')).not.toBeInTheDocument();

    await userEvent.click(screen.getByTestId('game-settings-trigger'));
    await userEvent.click(screen.getByTestId('game-settings-return-previous'));
    expect(onReturnToPreviousGame).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('game-settings-panel')).not.toBeInTheDocument();
  });

  it('shows Surrender only in an active non-surrendered multiplayer seat and invokes handler', async () => {
    const onSurrenderClick = vi.fn();
    const { rerender, props } = renderGameSettings({
      viewMode: 'multiplayer',
      onSurrenderClick,
      isSurrendered: false,
    });
    await userEvent.click(screen.getByTestId('game-settings-trigger'));
    const surrenderBtn = screen.getByTestId('game-settings-surrender');
    expect(surrenderBtn).toHaveTextContent('Surrender');
    await userEvent.click(surrenderBtn);
    expect(onSurrenderClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('game-settings-panel')).not.toBeInTheDocument();

    rerender(<GameSettingsMenu {...props} isSurrendered={true} />);
    await userEvent.click(screen.getByTestId('game-settings-trigger'));
    expect(
      screen.queryByTestId('game-settings-surrender'),
    ).not.toBeInTheDocument();

    rerender(
      <GameSettingsMenu {...props} isSurrendered={false} gameOver={true} />,
    );
    expect(
      screen.queryByTestId('game-settings-surrender'),
    ).not.toBeInTheDocument();

    rerender(
      <GameSettingsMenu
        {...props}
        isSurrendered={false}
        gameOver={false}
        matchSummary={{ ...MATCH, status: 'completed' }}
      />,
    );
    expect(
      screen.queryByTestId('game-settings-surrender'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('game-settings-type')).toHaveTextContent(
      'Concluded',
    );
    expect(
      screen.getByTestId('game-settings-type-concluded'),
    ).toBeInTheDocument();
  });

  it('shows Administrator submenu only for the game creator outside the lobby', async () => {
    const onOpenAdminTools = vi.fn();
    const onToggleAdminOverride = vi.fn();
    const onResolveTurn = vi.fn();
    const onExitAdmin = vi.fn();

    const { rerender, props } = renderGameSettings({
      isGameCreator: false,
      onOpenAdminTools,
      onToggleAdminOverride,
      onResolveTurn,
      onExitAdmin,
    });

    await userEvent.click(screen.getByTestId('game-settings-trigger'));
    expect(
      screen.queryByTestId('game-settings-admin-settings'),
    ).not.toBeInTheDocument();

    rerender(
      <GameSettingsMenu
        {...props}
        isGameCreator={true}
        adminOverrideActive={true}
      />,
    );

    expect(screen.getByTestId('game-settings-trigger')).toHaveAttribute(
      'data-admin-active',
      'true',
    );
    await userEvent.click(screen.getByTestId('game-settings-admin-settings'));
    const adminPanel = screen.getByTestId('admin-settings-panel');
    expect(adminPanel).toBeInTheDocument();
    expect(
      within(adminPanel).getByRole('heading', { name: 'Administrator' }),
    ).toBeInTheDocument();
    const backBtn = within(adminPanel).getByTestId('game-settings-back');
    expect(backBtn).toHaveAttribute('aria-label', 'Back');
    expect(backBtn).toHaveTextContent('');
    expect(screen.getByTestId('btn-toggle-direct-edit')).toHaveAttribute(
      'data-active',
      'true',
    );

    await userEvent.click(backBtn);
    expect(screen.getByTestId('game-settings-copy-link')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('game-settings-admin-settings'));
    await userEvent.click(screen.getByTestId('btn-exit-admin-mode'));
    expect(onExitAdmin).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('game-settings-panel')).not.toBeInTheDocument();
  });

  it('closes on Escape and returns focus to trigger', async () => {
    renderGameSettings();
    const trigger = screen.getByTestId('game-settings-trigger');
    await userEvent.click(trigger);
    expect(screen.getByTestId('game-settings-panel')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('game-settings-panel')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('copies the match link for players and spectators, and nowhere else', async () => {
    const writeText = vi.fn(async () => {});
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const { rerender, props } = renderGameSettings({ playerPower: null });
    await user.click(screen.getByTestId('game-settings-trigger'));
    const item = screen.getByTestId('game-settings-copy-link');
    expect(item).toHaveTextContent('Copy Game Link');
    await user.click(item);
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/game/mp_1`,
    );
    expect(item).toHaveTextContent('Link copied');

    rerender(
      <GameSettingsMenu
        {...props}
        viewMode="sandbox"
        matchSummary={{ ...MATCH, game_id: 'saved_1', is_sandbox: true }}
      />,
    );
    expect(
      screen.queryByTestId('game-settings-copy-link'),
    ).not.toBeInTheDocument();
  });

  it('says the copy failed when the browser refuses the clipboard', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      configurable: true,
    });
    Object.defineProperty(document, 'execCommand', {
      value: () => false,
      configurable: true,
      writable: true,
    });
    renderGameSettings({ playerPower: null });
    await user.click(screen.getByTestId('game-settings-trigger'));
    const item = screen.getByTestId('game-settings-copy-link');
    await user.click(item);
    expect(item).toHaveTextContent('Copy failed');
    expect(item).not.toHaveTextContent('Link copied');
  });

  it('shows Switch Game with inline current game subtext and switches on click', async () => {
    const otherGame = {
      game_id: 'mp_2',
      name: 'Mediterranean Storm',
      status: 'active',
      season: 'Fall',
      year: 1903,
      phase: 'Movement',
      created_by: 'alice@example.test',
      creator_id: 'user-alice',
      created_at: '2026-11-01T00:00:00Z',
      participants: {},
      finalized_powers: [],
      is_sandbox: false,
    } as MultiplayerGameSummary;
    const onSelectGame = vi.fn();
    const finishedGame = {
      ...otherGame,
      game_id: 'mp_done',
      name: 'Old Campaign',
      status: 'completed',
    } as MultiplayerGameSummary;
    const { rerender, props } = renderGameSettings({
      activeGameId: 'mp_1',
      myGames: [MATCH, otherGame, finishedGame],
      onSelectGame,
    });

    await userEvent.click(screen.getByTestId('game-settings-trigger'));
    const switchBtn = screen.getByTestId('game-settings-change-game');
    expect(switchBtn).toHaveTextContent('Imperial Concert');
    expect(switchBtn).toHaveTextContent('Live');
    expect(screen.queryByTestId('change-game-list')).not.toBeInTheDocument();

    await userEvent.click(switchBtn);
    const list = screen.getByTestId('change-game-list');
    expect(list).toBeInTheDocument();

    const currentItem = within(list).getByTestId('change-game-item-mp_1');
    const otherItem = within(list).getByTestId('change-game-item-mp_2');
    expect(
      within(list).queryByTestId('change-game-item-mp_done'),
    ).not.toBeInTheDocument();
    expect(currentItem).toHaveAttribute('data-current', 'true');
    expect(otherItem).toHaveAttribute('data-current', 'false');

    await userEvent.click(otherItem);
    expect(onSelectGame).toHaveBeenCalledWith(otherGame);
    expect(screen.queryByTestId('game-settings-panel')).not.toBeInTheDocument();

    rerender(
      <GameSettingsMenu {...props} viewMode="sandbox" matchSummary={null} />,
    );
    await userEvent.click(screen.getByTestId('game-settings-trigger'));
    expect(screen.getByTestId('game-settings-change-game')).toHaveTextContent(
      'Sandbox',
    );
  });
});
