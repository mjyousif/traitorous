// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { notificationStore } from '../../lib/notificationStore';
import type { AuthUser, MultiplayerGameSummary } from '../../types/diplomacy';
import { SurrenderModal } from '../game/SurrenderModal';
import { CompactTopBar, type CompactTopBarProps } from './CompactTopBar';

const noop = () => {};

const ALICE: AuthUser = {
  id: 'user-alice',
  email: 'alice@example.test',
  displayName: 'Alice',
};

const MATCH: MultiplayerGameSummary = {
  game_id: 'mp_1',
  name: 'Phone Test',
  status: 'active',
  season: 'Spring',
  year: 1901,
  phase: 'Movement',
  created_by: 'alice@example.test',
  created_at: '2026-11-07T00:00:00Z',
  participants: {},
  finalized_powers: [],
  is_sandbox: false,
};

function makeProps(
  overrides: Partial<CompactTopBarProps> = {},
): CompactTopBarProps {
  return {
    viewMode: 'sandbox',
    turn: { season: 'Spring', year: 1901, phase: 'Movement' },
    winner: null,
    onBackToLobby: vi.fn(),
    matchSummary: null,
    playerPower: 'FRANCE',
    onOpenDisplaySettings: vi.fn(),
    authUser: null,
    onSignIn: vi.fn(),
    onSignOut: vi.fn(),
    ...overrides,
  };
}

describe('CompactTopBar', () => {
  it('shows the brand and AccountDropdownMenu in the lobby, without game navigation or GameSettingsMenu', () => {
    render(<CompactTopBar {...makeProps({ viewMode: 'lobby' })} />);
    expect(screen.getByTestId('compact-brand')).toHaveTextContent('Traitorous');
    expect(screen.getByTestId('account-menu-trigger')).toBeInTheDocument();
    expect(
      screen.queryByTestId('compact-back-lobby-btn'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('compact-tools-toggle'),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('turn-chronicle-pill')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('game-settings-trigger'),
    ).not.toBeInTheDocument();
  });

  it('shows ←, ≡, TurnChronicle, GameSettingsMenu, and AccountDropdownMenu in a game', async () => {
    const onToggleTools = vi.fn();
    const onSelectHistoryTurn = vi.fn();
    const { rerender, ...view } = render(
      <CompactTopBar
        {...makeProps({
          onToggleTools,
          toolsOpen: false,
          historyEntries: [
            { index: 0, season: 'Spring', year: 1901, phase: 'Movement' },
          ],
          turn: { season: 'Fall', year: 1901, phase: 'Movement' },
          onSelectHistoryTurn,
        })}
      />,
    );

    const toolsToggle = screen.getByTestId('compact-tools-toggle');
    expect(toolsToggle).toHaveAttribute('aria-label', 'Tools');
    expect(
      toolsToggle.querySelector('[data-testid="press-unread-badge"]'),
    ).toBeNull();
    await userEvent.click(toolsToggle);
    expect(onToggleTools).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByTestId('compact-back-lobby-btn'));
    expect(screen.getByTestId('compact-back-lobby-btn')).toHaveAttribute(
      'aria-label',
      'Back to lobby',
    );

    expect(screen.getByTestId('turn-chronicle-pill')).toHaveTextContent(
      'Fall 1901 Movement',
    );
    await userEvent.click(screen.getByTestId('turn-history-select'));
    await userEvent.click(screen.getByTestId('turn-history-option-0'));
    expect(onSelectHistoryTurn).toHaveBeenCalledWith(0);

    expect(screen.getByTestId('game-settings-trigger')).toBeInTheDocument();
    expect(screen.getByTestId('account-menu-trigger')).toBeInTheDocument();

    rerender(
      <CompactTopBar
        {...makeProps({
          onToggleTools,
          toolsOpen: true,
        })}
      />,
    );
    expect(screen.getByTestId('compact-tools-toggle')).toHaveAttribute(
      'aria-label',
      'Close tools',
    );
    view.unmount();
  });

  it('wires sandbox and multiplayer GameSettingsMenu actions (flask/crown, save/reset/delete/return/surrender, administrator + red badge)', async () => {
    const onSaveSandbox = vi.fn();
    const onResetSandbox = vi.fn();
    const onDeleteSandbox = vi.fn();
    const onReturnToPreviousGame = vi.fn();
    const onSurrenderClick = vi.fn();
    const onToggleAdminOverride = vi.fn();

    const { rerender } = render(
      <CompactTopBar
        {...makeProps({
          viewMode: 'sandbox',
          matchSummary: {
            ...MATCH,
            game_id: 'sbx_saved_1',
            name: 'Balkans Study',
            is_sandbox: true,
            is_draft: false,
          },
          isGameCreator: true,
          onSaveSandbox,
          onResetSandbox,
          onDeleteSandbox,
          onReturnToPreviousGame,
          onToggleAdminOverride,
        })}
      />,
    );

    const trigger = screen.getByTestId('game-settings-trigger');
    expect(trigger).toHaveAttribute('data-icon', 'flask');
    expect(trigger).toHaveAttribute('data-admin-active', 'false');

    await userEvent.click(trigger);
    await userEvent.click(screen.getByTestId('game-settings-save-sandbox'));
    expect(onSaveSandbox).toHaveBeenCalledTimes(1);

    await userEvent.click(trigger);
    await userEvent.click(screen.getByTestId('game-settings-reset-sandbox'));
    expect(onResetSandbox).toHaveBeenCalledTimes(1);

    await userEvent.click(trigger);
    await userEvent.click(screen.getByTestId('game-settings-delete-sandbox'));
    expect(onDeleteSandbox).toHaveBeenCalledTimes(1);

    await userEvent.click(trigger);
    await userEvent.click(screen.getByTestId('game-settings-return-previous'));
    expect(onReturnToPreviousGame).toHaveBeenCalledTimes(1);

    rerender(
      <CompactTopBar
        {...makeProps({
          viewMode: 'multiplayer',
          matchSummary: MATCH,
          isGameCreator: true,
          adminOverrideActive: true,
          onSurrenderClick,
          isSurrendered: false,
          onToggleAdminOverride,
        })}
      />,
    );
    expect(trigger).toHaveAttribute('data-icon', 'crown');
    expect(trigger).toHaveAttribute('data-admin-active', 'true');

    await userEvent.click(trigger);
    await userEvent.click(screen.getByTestId('game-settings-admin-settings'));
    expect(screen.getByTestId('btn-toggle-direct-edit')).toHaveAttribute(
      'data-active',
      'true',
    );
    await userEvent.click(screen.getByTestId('game-settings-back'));
    await userEvent.click(screen.getByTestId('game-settings-surrender'));
    expect(onSurrenderClick).toHaveBeenCalledTimes(1);
  });

  it('wires AccountDropdownMenu Display Settings (outside lobby), Switch Game, and Sign In/Out', async () => {
    const onSignIn = vi.fn();
    const onSignOut = vi.fn();
    const onSelectGame = vi.fn();
    const onOpenDisplaySettings = vi.fn();
    const { rerender } = render(
      <CompactTopBar
        {...makeProps({
          viewMode: 'lobby',
          onSignIn,
          onSignOut,
          onSelectGame,
          onOpenDisplaySettings,
        })}
      />,
    );

    const trigger = screen.getByTestId('account-menu-trigger');
    await userEvent.click(trigger);
    expect(
      screen.getByTestId('account-menu-display-settings'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('account-menu-signin'));
    expect(onSignIn).toHaveBeenCalledTimes(1);

    const otherMatch = {
      ...MATCH,
      game_id: 'mp_2',
      name: 'Second Front',
    } as MultiplayerGameSummary;
    rerender(
      <CompactTopBar
        {...makeProps({
          viewMode: 'multiplayer',
          activeGameId: 'mp_1',
          matchSummary: MATCH,
          myGames: [MATCH, otherMatch],
          authUser: ALICE,
          onSignIn,
          onSignOut,
          onSelectGame,
          onOpenDisplaySettings,
        })}
      />,
    );

    await userEvent.click(trigger);
    await userEvent.click(screen.getByTestId('account-menu-display-settings'));
    expect(onOpenDisplaySettings).toHaveBeenCalledTimes(1);

    await userEvent.click(trigger);
    await userEvent.click(screen.getByTestId('game-settings-trigger'));
    await userEvent.click(screen.getByTestId('game-settings-change-game'));
    expect(screen.queryByTestId('change-game-item-solo')).toBeNull();
    await userEvent.click(screen.getByTestId('change-game-item-mp_2'));
    expect(onSelectGame).toHaveBeenCalledWith(otherMatch);

    await userEvent.click(trigger);
    await userEvent.click(screen.getByTestId('account-menu-signout'));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it('shows the winner badge when won and opens GameOverModal on click', async () => {
    const onOpenGameOverModal = vi.fn();
    render(
      <CompactTopBar
        {...makeProps({
          winner: 'FRANCE',
          onOpenGameOverModal,
        })}
      />,
    );
    const pill = screen.getByTestId('game-over-pill');
    expect(pill).toHaveAttribute(
      'aria-label',
      'France wins. View match summary.',
    );
    await userEvent.click(pill);
    expect(onOpenGameOverModal).toHaveBeenCalledTimes(1);
  });

  it('replaces the turn clock with the winner pill when a game is won', () => {
    render(
      <CompactTopBar
        {...makeProps({
          winner: 'TURKEY',
          turnClock: {
            timer: null,
            seatPower: 'FRANCE',
            isHost: false,
            hypothetical: false,
            onStart: vi.fn(),
            onVote: vi.fn(),
            onExtend: vi.fn(),
            onReady: vi.fn(),
          },
        })}
      />,
    );
    expect(screen.getByTestId('game-over-pill')).toHaveAttribute(
      'aria-label',
      'Turkey wins. View match summary.',
    );
    expect(screen.queryByText('Paused')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('top-bar-timer-trigger'),
    ).not.toBeInTheDocument();
  });

  it('shows search trigger and back-to-lobby profile bar in profile view', async () => {
    const onOpenSearch = vi.fn();
    const onBackToLobby = vi.fn();
    render(
      <CompactTopBar
        {...makeProps({
          viewMode: 'profile',
          onOpenSearch,
          onBackToLobby,
        })}
      />,
    );
    expect(screen.getByTestId('compact-brand')).toHaveTextContent(
      'Envoy Profile',
    );
    expect(screen.queryByTestId('turn-chronicle-pill')).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('navbar-search-trigger'));
    expect(onOpenSearch).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByTestId('compact-back-lobby-btn'));
    expect(onBackToLobby).toHaveBeenCalledTimes(1);
  });
});

describe('SurrenderModal on a phone', () => {
  const renderModal = (summary: MultiplayerGameSummary) =>
    renderToString(
      React.createElement(SurrenderModal, {
        isOpen: true,
        onClose: noop,
        game: summary,
        power: 'FRANCE',
        onSurrender: async () => {},
        onReleaseSeat: async () => {},
        onHideGame: async () => {},
        onDeleteSandbox: async () => {},
      }),
    );

  it('spells out the difference between the two surrender buttons in an active match', () => {
    const html = renderModal(MATCH);
    expect(html).toContain('data-testid="surrender-choice-note"');
    expect(html).toMatch(
      /<p(?=[^>]*class="[^"]*compact-only")(?=[^>]*data-testid="surrender-choice-note")/,
    );
    expect(html).toContain('Spectate keeps you in the room as an observer');
  });

  it('has no such note before the match starts', () => {
    expect(renderModal({ ...MATCH, status: 'pregame' })).not.toContain(
      'data-testid="surrender-choice-note"',
    );
  });
});

describe('CompactTopBar: notification bell', () => {
  it('omits the standalone bell and titles the notifications page', () => {
    const onOpenNotifications = vi.fn();
    const { rerender } = render(
      <CompactTopBar
        {...makeProps({ viewMode: 'lobby', onOpenNotifications })}
      />,
    );
    expect(screen.queryByTestId('notification-bell')).not.toBeInTheDocument();

    rerender(
      <CompactTopBar
        {...makeProps({
          viewMode: 'notifications',
          authUser: ALICE,
          onOpenNotifications,
        })}
      />,
    );
    expect(screen.getByTestId('compact-brand')).toHaveTextContent(
      'Notifications',
    );
    expect(screen.queryByTestId('notification-bell')).not.toBeInTheDocument();
  });
});

describe('CompactTopBar: notifications on a board', () => {
  it('moves the bell into the account menu, badging its trigger', async () => {
    notificationStore.reset();
    act(() => {
      notificationStore.setAccount(ALICE.id);
      notificationStore.syncCount(ALICE.id, {
        unread_count: 2,
        unread_game_ids: ['mp_2'],
      });
    });
    const onOpenNotifications = vi.fn();
    render(
      <CompactTopBar
        {...makeProps({
          viewMode: 'multiplayer',
          activeGameId: 'mp_1',
          matchSummary: MATCH,
          authUser: ALICE,
          onOpenNotifications,
        })}
      />,
    );
    expect(screen.queryByTestId('notification-bell')).not.toBeInTheDocument();
    expect(screen.getByTestId('account-menu-unread-count')).toHaveTextContent(
      '2',
    );
    await userEvent.click(screen.getByTestId('account-menu-trigger'));
    expect(
      screen.getByTestId('account-menu-notifications-count'),
    ).toHaveTextContent('2');
    await userEvent.click(screen.getByTestId('account-menu-notifications'));
    expect(
      screen.getByTestId('account-menu-notifications-panel'),
    ).toBeInTheDocument();
    notificationStore.reset();
  });
});
