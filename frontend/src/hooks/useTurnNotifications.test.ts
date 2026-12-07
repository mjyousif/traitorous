// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  GameState,
  MultiplayerGameSummary,
  PhaseTimer,
  Power,
  TimerChoice,
} from '../types/diplomacy';
import { DEFAULT_DISPLAY_PREFS, type SoundWhen } from '../utils/displayPrefs';
import * as soundEffects from '../utils/soundEffects';
import {
  _resetSoundThrottleForTests,
  type SoundPrefs,
} from '../utils/soundNotifications';
import {
  computeTurnAttention,
  DEFAULT_DOCUMENT_TITLE,
  formatDocumentTitle,
  useTurnNotifications,
} from './useTurnNotifications';

function makeGameState(overrides: Partial<GameState> = {}): GameState {
  return {
    game_id: 'g1',
    season: 'Spring',
    year: 1901,
    phase: 'Movement',
    scenario_id: 'standard',
    active_power: 'FRANCE',
    units: [
      { id: 'FRA_A_PAR', power: 'FRANCE', unit_type: 'A', province: 'PAR' },
      { id: 'ENG_F_LON', power: 'ENGLAND', unit_type: 'F', province: 'LON' },
    ],
    orders: {},
    ownership: { PAR: 'FRANCE', LON: 'ENGLAND' },
    finalized_powers: [],
    surrendered_powers: [],
    issues: [],
    turn_history: [],
    timer: null,
    ...overrides,
  };
}

function makeSummary(
  powers: Power[] = ['FRANCE', 'ENGLAND'],
): MultiplayerGameSummary {
  const participants = Object.fromEntries(
    powers.map((power) => [
      power,
      {
        power,
        user_id: `uid-${power}`,
        email: `${power.toLowerCase()}@example.test`,
        display_name: power,
        joined_at: '2026-01-01T00:00:00Z',
        is_host: power === 'FRANCE',
        surrendered: false,
      },
    ]),
  );
  return {
    game_id: 'g1',
    name: 'Test Match',
    status: 'active',
    season: 'Spring',
    year: 1901,
    phase: 'Movement',
    created_by: 'FRANCE',
    created_at: '2026-01-01T00:00:00Z',
    participants,
    finalized_powers: [],
    is_sandbox: false,
  };
}

function makeVotingTimer(
  votes: Partial<Record<Power, TimerChoice>> = {},
): PhaseTimer {
  return {
    stage: 'voting',
    deadline: 9999999999,
    minutes: null,
    players: ['FRANCE', 'ENGLAND'],
    votes,
    extend_requests: [],
    pause_requests: [],
    seconds_left: null,
    ready_powers: [],
    remaining_seconds: 45,
    extensions_needed: 1,
    vote_minutes: [15, 20, 30],
    host_paused: false,
  };
}

function soundPrefs(
  overrides: Partial<SoundPrefs> & { when?: SoundWhen } = {},
): SoundPrefs {
  const { when, ...rest } = overrides;
  return {
    soundNotifications: true,
    soundEvents: DEFAULT_DISPLAY_PREFS.soundEvents,
    soundWhen: when ?? 'background',
    ...rest,
  };
}

function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  });
}

describe('computeTurnAttention & formatDocumentTitle', () => {
  it('flags needsMove when player has unfinalized required orders', () => {
    const gs = makeGameState();
    const attention = computeTurnAttention({
      viewMode: 'multiplayer',
      gameState: gs,
      activeGameSummary: makeSummary(),
      lockedPower: 'FRANCE',
      sandboxGameId: null,
      hypotheticalMatchTimer: null,
    });
    expect(attention).toEqual({ needsMove: true, needsVote: false });
    expect(formatDocumentTitle('multiplayer', gs, attention)).toBe(
      '● Your Move — Spring 1901 Movement · Traitorous',
    );
  });

  it('asks nothing of a player in the waiting room', () => {
    const gs = makeGameState();
    const attention = computeTurnAttention({
      viewMode: 'multiplayer',
      gameState: gs,
      activeGameSummary: { ...makeSummary(), status: 'pregame' },
      lockedPower: 'FRANCE',
      sandboxGameId: null,
      hypotheticalMatchTimer: null,
    });
    expect(attention).toEqual({ needsMove: false, needsVote: false });
    expect(formatDocumentTitle('multiplayer', gs, attention, true)).toBe(
      'Waiting room · Traitorous',
    );
  });

  it('clears needsMove once finalized, surrendered, or without retreats', () => {
    const finalized = makeGameState({ finalized_powers: ['FRANCE'] });
    expect(
      computeTurnAttention({
        viewMode: 'multiplayer',
        gameState: finalized,
        activeGameSummary: makeSummary(),
        lockedPower: 'FRANCE',
        sandboxGameId: null,
        hypotheticalMatchTimer: null,
      }),
    ).toEqual({ needsMove: false, needsVote: false });

    const retreatNoDislodged = makeGameState({ phase: 'Retreats' });
    expect(
      computeTurnAttention({
        viewMode: 'multiplayer',
        gameState: retreatNoDislodged,
        activeGameSummary: makeSummary(),
        lockedPower: 'FRANCE',
        sandboxGameId: null,
        hypotheticalMatchTimer: null,
      }),
    ).toEqual({ needsMove: false, needsVote: false });
  });

  it('flags needsVote when timer is voting and player has not voted', () => {
    const gs = makeGameState({
      finalized_powers: ['FRANCE'],
      timer: makeVotingTimer({ ENGLAND: '15' }),
    });
    const attention = computeTurnAttention({
      viewMode: 'multiplayer',
      gameState: gs,
      activeGameSummary: makeSummary(),
      lockedPower: 'FRANCE',
      sandboxGameId: null,
      hypotheticalMatchTimer: null,
    });
    expect(attention).toEqual({ needsMove: false, needsVote: true });
    expect(formatDocumentTitle('multiplayer', gs, attention)).toBe(
      '● Vote Needed — Spring 1901 Movement · Traitorous',
    );
  });
});

describe('useTurnNotifications', () => {
  let chimeSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    chimeSpy = vi
      .spyOn(soundEffects, 'playAttentionChime')
      .mockResolvedValue(true);
    vi.spyOn(soundEffects, 'setupAudioUnlock').mockReturnValue(() => {});
    setDocumentHidden(true);
    _resetSoundThrottleForTests();
    document.title = DEFAULT_DOCUMENT_TITLE;
  });

  afterEach(() => {
    setDocumentHidden(false);
    vi.restoreAllMocks();
  });

  it('does not chime on initial load, but chimes when turn advances in a hidden tab', () => {
    const summary = makeSummary();
    const initial = makeGameState();
    const { rerender } = renderHook(
      ({ gs, sound = true }: { gs: GameState; sound?: boolean }) =>
        useTurnNotifications({
          viewMode: 'multiplayer',
          gameState: gs,
          activeGameSummary: summary,
          lockedPower: 'FRANCE',
          sandboxGameId: null,
          hypotheticalMatchTimer: null,
          soundPrefs: soundPrefs({ soundNotifications: sound }),
        }),
      { initialProps: { gs: initial } },
    );

    expect(chimeSpy).not.toHaveBeenCalled();
    expect(document.title).toBe(
      '● Your Move — Spring 1901 Movement · Traitorous',
    );

    const nextTurn = makeGameState({ season: 'Fall', finalized_powers: [] });
    rerender({ gs: nextTurn });

    expect(chimeSpy).toHaveBeenCalledTimes(1);
    expect(chimeSpy).toHaveBeenCalledWith('move');
    expect(document.title).toBe(
      '● Your Move — Fall 1901 Movement · Traitorous',
    );
  });

  it('chimes with "vote" when a vote opens in a hidden tab', () => {
    const summary = makeSummary();
    const initial = makeGameState({
      finalized_powers: ['FRANCE'],
      timer: null,
    });
    const { rerender } = renderHook(
      ({ gs }: { gs: GameState }) =>
        useTurnNotifications({
          viewMode: 'multiplayer',
          gameState: gs,
          activeGameSummary: summary,
          lockedPower: 'FRANCE',
          sandboxGameId: null,
          hypotheticalMatchTimer: null,
          soundPrefs: soundPrefs(),
        }),
      { initialProps: { gs: initial } },
    );

    const voteOpened = makeGameState({
      finalized_powers: ['FRANCE'],
      timer: makeVotingTimer(),
    });
    rerender({ gs: voteOpened });

    expect(chimeSpy).toHaveBeenCalledTimes(1);
    expect(chimeSpy).toHaveBeenCalledWith('vote');
    expect(document.title).toBe(
      '● Vote Needed — Spring 1901 Movement · Traitorous',
    );
  });

  it('does not chime when tab is visible or sound is muted', () => {
    const summary = makeSummary();
    const initial = makeGameState();
    setDocumentHidden(false);

    const { rerender } = renderHook(
      ({ gs, sound }: { gs: GameState; sound: boolean }) =>
        useTurnNotifications({
          viewMode: 'multiplayer',
          gameState: gs,
          activeGameSummary: summary,
          lockedPower: 'FRANCE',
          sandboxGameId: null,
          hypotheticalMatchTimer: null,
          soundPrefs: soundPrefs({ soundNotifications: sound }),
        }),
      { initialProps: { gs: initial, sound: true } },
    );

    rerender({ gs: makeGameState({ season: 'Fall' }), sound: true });
    expect(chimeSpy).not.toHaveBeenCalled();

    setDocumentHidden(true);
    rerender({ gs: makeGameState({ year: 1902 }), sound: false });
    expect(chimeSpy).not.toHaveBeenCalled();
  });

  it('plays the soft turn chime when the turn changes and nothing is owed (#552)', () => {
    const summary = makeSummary();
    // France has finalized; the next phase is a retreat France takes no part in
    const { rerender } = renderHook(
      ({ gs }: { gs: GameState }) =>
        useTurnNotifications({
          viewMode: 'multiplayer',
          gameState: gs,
          activeGameSummary: summary,
          lockedPower: 'FRANCE',
          sandboxGameId: null,
          hypotheticalMatchTimer: null,
          soundPrefs: soundPrefs(),
        }),
      { initialProps: { gs: makeGameState({ finalized_powers: ['FRANCE'] }) } },
    );
    rerender({
      gs: makeGameState({ phase: 'Retreats', retreats: {} }),
    });
    expect(chimeSpy).toHaveBeenCalledTimes(1);
    expect(chimeSpy).toHaveBeenCalledWith('turn');
  });

  it('plays in a visible tab when set to always, and respects the turn switch', () => {
    setDocumentHidden(false);
    const summary = makeSummary();
    const { rerender } = renderHook(
      ({ gs, prefs }: { gs: GameState; prefs: SoundPrefs }) =>
        useTurnNotifications({
          viewMode: 'multiplayer',
          gameState: gs,
          activeGameSummary: summary,
          lockedPower: 'FRANCE',
          sandboxGameId: null,
          hypotheticalMatchTimer: null,
          soundPrefs: prefs,
        }),
      {
        initialProps: {
          gs: makeGameState(),
          prefs: soundPrefs({ when: 'always' }),
        },
      },
    );
    rerender({
      gs: makeGameState({ season: 'Fall' }),
      prefs: soundPrefs({ when: 'always' }),
    });
    expect(chimeSpy).toHaveBeenCalledTimes(1);

    _resetSoundThrottleForTests();
    rerender({
      gs: makeGameState({ year: 1902 }),
      prefs: soundPrefs({
        when: 'always',
        soundEvents: { ...DEFAULT_DISPLAY_PREFS.soundEvents, turn: false },
      }),
    });
    expect(chimeSpy).toHaveBeenCalledTimes(1);
  });

  it('never chimes for turns stepped through in Hypothetical Mode, but does for the real turn on return', () => {
    const summary = makeSummary();
    const { rerender } = renderHook(
      ({ gs, sbx }: { gs: GameState; sbx: string | null }) =>
        useTurnNotifications({
          viewMode: 'multiplayer',
          gameState: gs,
          activeGameSummary: summary,
          lockedPower: 'FRANCE',
          sandboxGameId: sbx,
          hypotheticalMatchTimer: null,
          soundPrefs: soundPrefs(),
        }),
      { initialProps: { gs: makeGameState(), sbx: null as string | null } },
    );
    rerender({ gs: makeGameState({ game_id: 'sbx_1' }), sbx: 'sbx_1' });
    rerender({
      gs: makeGameState({ game_id: 'sbx_1', season: 'Fall' }),
      sbx: 'sbx_1',
    });
    rerender({
      gs: makeGameState({ game_id: 'sbx_1', year: 1902 }),
      sbx: 'sbx_1',
    });
    expect(chimeSpy).not.toHaveBeenCalled();

    // The real match resolved meanwhile and the player is put back on it
    rerender({ gs: makeGameState({ season: 'Fall' }), sbx: null });
    expect(chimeSpy).toHaveBeenCalledTimes(1);
    expect(chimeSpy).toHaveBeenCalledWith('move');
  });

  it('never chimes a spectator or a solo sandbox', () => {
    const summary = makeSummary();
    const { rerender } = renderHook(
      ({
        gs,
        mode,
        power,
      }: {
        gs: GameState;
        mode: 'multiplayer' | 'sandbox';
        power: Power | null;
      }) =>
        useTurnNotifications({
          viewMode: mode,
          gameState: gs,
          activeGameSummary: summary,
          lockedPower: power,
          sandboxGameId: null,
          hypotheticalMatchTimer: null,
          soundPrefs: soundPrefs(),
        }),
      {
        initialProps: {
          gs: makeGameState(),
          mode: 'multiplayer' as 'multiplayer' | 'sandbox',
          power: null as Power | null,
        },
      },
    );
    rerender({
      gs: makeGameState({ season: 'Fall' }),
      mode: 'multiplayer',
      power: null,
    });
    rerender({
      gs: makeGameState({ game_id: 'solo_1' }),
      mode: 'sandbox',
      power: 'FRANCE',
    });
    rerender({
      gs: makeGameState({ game_id: 'solo_1', year: 1902 }),
      mode: 'sandbox',
      power: 'FRANCE',
    });
    expect(chimeSpy).not.toHaveBeenCalled();
  });
});
