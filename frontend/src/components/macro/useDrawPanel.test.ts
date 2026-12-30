// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { suggestionStore } from '../../lib/suggestionStore';
import type {
  GameState,
  MultiplayerGameSummary,
  Order,
  ProvinceInfo,
} from '../../types/diplomacy';
import {
  activeDrawProposal,
  remainingDrawPowers,
  useDrawWorkspace,
} from './useDrawPanel';

const state = (extra: Partial<GameState> = {}): GameState =>
  ({
    game_id: 'mp_1',
    season: 'Spring',
    year: 1905,
    phase: 'Movement',
    draw_proposal: {
      proposer: 'FRANCE',
      powers: ['FRANCE', 'ENGLAND'],
      accepted: ['FRANCE'],
      season: 'Spring',
      year: 1905,
      phase: 'Movement',
    },
    ...extra,
  }) as GameState;

describe('activeDrawProposal', () => {
  it('holds only for the turn it was made in and while the game goes on', () => {
    expect(activeDrawProposal(state())?.proposer).toBe('FRANCE');
    expect(activeDrawProposal(state({ season: 'Fall' }))).toBeNull();
    expect(activeDrawProposal(state({ winner: 'FRANCE' }))).toBeNull();
    expect(activeDrawProposal(state({ draw_proposal: null }))).toBeNull();
  });
});

describe('remainingDrawPowers', () => {
  it('gives a vote only to seated, unsurrendered powers still in the game', () => {
    const summary = {
      participants: {
        FRANCE: { power: 'FRANCE' },
        ENGLAND: { power: 'ENGLAND' },
        TURKEY: { power: 'TURKEY' },
        ITALY: { power: 'ITALY' },
        RUSSIA: { power: 'RUSSIA' },
      },
    } as unknown as MultiplayerGameSummary;
    const game = state({
      surrendered_powers: ['ITALY'],
      // Turkey has no centers left but still a unit; Russia has neither.
      units: [{ power: 'TURKEY' }, { power: 'FRANCE' }],
    } as unknown as Partial<GameState>);
    // Germany holds centers but has no player, so it has no vote either.
    const centers = { FRANCE: 10, ENGLAND: 8, ITALY: 4, GERMANY: 5 };
    expect(remainingDrawPowers(game, summary, centers)).toEqual([
      'FRANCE',
      'ENGLAND',
      'TURKEY',
    ]);
  });
});

describe('useDrawWorkspace mutual exclusivity', () => {
  beforeEach(() => suggestionStore.reset());

  it('clears an active suggestion when draw opens, and closes draw when a suggestion opens', () => {
    const onExpandRight = vi.fn();
    const order: Order = {
      unit_id: 'ENG_F_LON',
      power: 'ENGLAND',
      unit_type: 'F',
      origin: 'LON',
      order_type: 'MOVE',
      target: 'ENG',
      via_convoy: false,
      is_explicit: true,
    };
    const game = state({
      units: [
        { id: 'ENG_F_LON', power: 'ENGLAND', unit_type: 'F', province: 'LON' },
        { id: 'FRA_A_PAR', power: 'FRANCE', unit_type: 'A', province: 'PAR' },
      ],
      orders: {},
      ownership: { LON: 'ENGLAND', PAR: 'FRANCE' },
      winner: null,
    } as unknown as Partial<GameState>);
    const provinces: Record<string, ProvinceInfo> = {
      LON: {
        id: 'LON',
        name: 'London',
        type: 'COAST',
        is_supply_center: true,
        home_power: 'ENGLAND',
        coasts: [],
        army_adj: [],
        fleet_adj: {},
      },
      PAR: {
        id: 'PAR',
        name: 'Paris',
        type: 'LAND',
        is_supply_center: true,
        home_power: 'FRANCE',
        coasts: [],
        army_adj: [],
        fleet_adj: {},
      },
    };

    const summary = {
      participants: {
        FRANCE: { power: 'FRANCE' },
        ENGLAND: { power: 'ENGLAND' },
      },
      status: 'active',
    } as unknown as MultiplayerGameSummary;

    const { result } = renderHook(() =>
      useDrawWorkspace(
        {
          gameState: game,
          summary,
          provinces,
          seatPower: 'FRANCE',
          live: true,
        },
        onExpandRight,
      ),
    );

    // 1. Suggestion active, draw closed
    act(() =>
      suggestionStore.startDraft(
        ['ENGLAND'],
        'Spring 1905 Movement',
        false,
        [order],
        'm1',
        'FRANCE',
      ),
    );
    expect(suggestionStore.getState().draft).not.toBeNull();
    expect(result.current.drawOpen).toBe(false);

    // 2. Click draw card -> suggestion clears, draw opens
    act(() => result.current.pressDraw?.onView());
    expect(result.current.drawOpen).toBe(true);
    expect(suggestionStore.getState().draft).toBeNull();
    expect(onExpandRight).toHaveBeenCalledTimes(1);

    // 3. Click suggestion card -> draw closes automatically
    act(() =>
      suggestionStore.startDraft(
        ['ENGLAND'],
        'Spring 1905 Movement',
        false,
        [order],
        'm2',
        'FRANCE',
      ),
    );
    expect(result.current.drawOpen).toBe(false);
    expect(suggestionStore.getState().draft?.sourceMessageId).toBe('m2');
  });
});
