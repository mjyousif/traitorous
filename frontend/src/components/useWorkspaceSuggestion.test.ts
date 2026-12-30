// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TurnHistory } from '../hooks/useTurnHistory';
import { suggestionStore } from '../lib/suggestionStore';
import type { GameState, Order, PressMessage, Unit } from '../types/diplomacy';
import { useWorkspaceSuggestion } from './useWorkspaceSuggestion';

const FRA_UNIT: Unit = {
  id: 'FRA_A_PAR',
  power: 'FRANCE',
  unit_type: 'A',
  province: 'PAR',
};
const FRA_MOVE: Order = {
  unit_id: 'FRA_A_PAR',
  power: 'FRANCE',
  unit_type: 'A',
  origin: 'PAR',
  order_type: 'MOVE',
  target: 'BUR',
  via_convoy: false,
  is_explicit: true,
};
const GAME: GameState = {
  season: 'Spring',
  year: 1901,
  phase: 'Movement',
  units: [FRA_UNIT],
  orders: {},
  winner: null,
} as GameState;
const ANON_MESSAGE: PressMessage = {
  id: 'm-anon',
  seq: 1,
  sender: null,
  anonymous: true,
  recipients: ['FRANCE'],
  body: '',
  sent_at: '2026-11-14T00:00:00Z',
  season: 'Spring',
  year: 1901,
  phase: 'Movement',
  orders: [FRA_MOVE],
};
const TURN_HISTORY = {
  entries: [],
  goLive: vi.fn(),
  select: vi.fn(),
  viewedSourceIndex: null,
} as unknown as TurnHistory;

beforeEach(() => suggestionStore.reset());

describe('useWorkspaceSuggestion', () => {
  it('routes a live incoming anonymous suggestion into the read-only sidebar instead of SuggestionPill', async () => {
    const setRightSidebarCollapsed = vi.fn();
    const { result } = renderHook(() =>
      useWorkspaceSuggestion({
        gameState: GAME,
        power: 'FRANCE',
        pressGameId: 'g1',
        directEditActive: false,
        sandboxMode: false,
        turnHistory: TURN_HISTORY,
        viewedEntry: null,
        historyTurn: null,
        rightSidebarCollapsed: true,
        setRightSidebarCollapsed,
      }),
    );

    act(() => suggestionStore.view(ANON_MESSAGE));

    expect(result.current.suggestionView).toBe(false);
    expect(result.current.suggestionDraft).toMatchObject({
      readOnly: true,
      label: 'anonymous suggestion',
      headerPrefix: 'Viewing',
      hasChanges: false,
      editablePowers: ['FRANCE'],
      orders: [FRA_MOVE],
      isCounterSuggestion: false,
      isOwnSuggestionUpdate: false,
    });
    expect(result.current.suggestionDraft?.onAcceptOrders).toBeDefined();
    expect(result.current.suggestionDraft?.onDeclineOrders).toBeDefined();
    expect(result.current.suggestionDraft?.onSend).toBeUndefined();
    expect(setRightSidebarCollapsed).toHaveBeenCalledWith(false);

    await act(async () => {
      await result.current.suggestionDraft?.onDeclineOrders?.();
    });
    expect(suggestionStore.getState().dismissedIds.has('m-anon')).toBe(true);
    expect(suggestionStore.getState().viewing).toBeNull();
  });

  it('uses local-only dismiss (no API call) for Decline on an anonymous public suggestion', async () => {
    const { result } = renderHook(() =>
      useWorkspaceSuggestion({
        gameState: GAME,
        power: 'FRANCE',
        pressGameId: 'g1',
        directEditActive: false,
        sandboxMode: false,
        turnHistory: TURN_HISTORY,
        viewedEntry: null,
        historyTurn: null,
        rightSidebarCollapsed: false,
        setRightSidebarCollapsed: vi.fn(),
      }),
    );

    act(() =>
      suggestionStore.startDraft(
        [],
        'Spring 1901 Movement',
        true,
        [FRA_MOVE],
        'm-anon-pub',
        null,
      ),
    );

    expect(result.current.suggestionDraft?.onDeclineOrders).toBeDefined();
    await act(async () => {
      await result.current.suggestionDraft?.onDeclineOrders?.();
    });
    expect(suggestionStore.getState().dismissedIds.has('m-anon-pub')).toBe(
      true,
    );
    expect(suggestionStore.getState().draft).toBeNull();
  });
});
