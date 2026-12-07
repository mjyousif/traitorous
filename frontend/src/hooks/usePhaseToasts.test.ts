// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameState, ProvinceInfo } from '../types/diplomacy';
import { DEFAULT_DISPLAY_PREFS } from '../utils/displayPrefs';
import * as sounds from '../utils/soundNotifications';
import { type UsePhaseToastsOptions, usePhaseToasts } from './usePhaseToasts';

const PROVINCES = {
  PAR: { id: 'PAR', name: 'Paris', type: 'LAND', is_supply_center: true },
  BUR: { id: 'BUR', name: 'Burgundy', type: 'LAND', is_supply_center: false },
  BEL: { id: 'BEL', name: 'Belgium', type: 'COAST', is_supply_center: true },
} as unknown as Record<string, ProvinceInfo>;

const board = (over: Partial<GameState> = {}) =>
  ({
    game_id: 'mp_1',
    map_id: 'europe_1901',
    season: 'Spring',
    year: 1901,
    phase: 'Movement',
    units: [
      { id: 'FRA_A_PAR', power: 'FRANCE', unit_type: 'A', province: 'PAR' },
    ],
    orders: {},
    ownership: { PAR: 'FRANCE', BUR: 'FRANCE' },
    finalized_powers: [],
    surrendered_powers: [],
    issues: [],
    turn_history: [],
    timer: null,
    ...over,
  }) as unknown as GameState;

function watch(over: Partial<UsePhaseToastsOptions> = {}) {
  const showPhaseToast = vi.fn();
  const onViewResults = vi.fn();
  const base: UsePhaseToastsOptions = {
    viewMode: 'multiplayer',
    gameState: board(),
    activeGameSummary: null,
    lockedPower: 'FRANCE',
    sandboxGameId: null,
    hypotheticalMatchTimer: null,
    provinces: PROVINCES,
    prefs: { ...DEFAULT_DISPLAY_PREFS, phaseToasts: true },
    showPhaseToast,
    onViewResults,
    ...over,
  };
  const view = renderHook((p: UsePhaseToastsOptions) => usePhaseToasts(p), {
    initialProps: base,
  });
  return {
    showPhaseToast,
    onViewResults,
    to: (o: Partial<UsePhaseToastsOptions>) => view.rerender({ ...base, ...o }),
  };
}

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('usePhaseToasts', () => {
  it('tells a player what their turn did, with a way into the results', () => {
    const { showPhaseToast, onViewResults, to } = watch();
    to({
      gameState: board({
        season: 'Fall',
        ownership: { PAR: 'FRANCE', BEL: 'FRANCE' },
      }),
    });
    expect(showPhaseToast).toHaveBeenCalledTimes(1);
    const toast = showPhaseToast.mock.calls[0][0];
    expect(toast.title).toBe('Spring 1901 Movement resolved');
    expect(toast.body).toContain('You gained Belgium (2 centres).');
    toast.action.onClick();
    expect(onViewResults).toHaveBeenCalledTimes(1);
  });

  it('gives a spectator the neutral version', () => {
    const { showPhaseToast, to } = watch({ lockedPower: null });
    to({ lockedPower: null, gameState: board({ season: 'Fall' }) });
    expect(showPhaseToast.mock.calls[0][0]).toMatchObject({
      title: 'Spring 1901 Movement resolved',
      body: null,
    });
  });

  it('shows nothing when the player turned phase summaries off, but still chimes', () => {
    const chime = vi.spyOn(sounds, 'playSoundNotification');
    const prefs = { ...DEFAULT_DISPLAY_PREFS, phaseToasts: false };
    const { showPhaseToast, to } = watch({ prefs });
    to({ prefs, gameState: board({ season: 'Fall' }) });
    expect(showPhaseToast).not.toHaveBeenCalled();
    expect(chime).toHaveBeenCalledTimes(1);
  });

  it('toasts a phase missed while away, without a chime', () => {
    watch().to({ viewMode: 'lobby' });
    const chime = vi.spyOn(sounds, 'playSoundNotification');
    const { showPhaseToast } = watch({ gameState: board({ season: 'Fall' }) });
    expect(showPhaseToast).toHaveBeenCalledTimes(1);
    expect(chime).not.toHaveBeenCalled();
  });
});
