// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pressStore } from '../lib/pressStore';
import type {
  AdminActionLogEntry,
  AuthUser,
  GameState,
  Power,
  PressMessage,
} from '../types/diplomacy';
import { DEFAULT_DISPLAY_PREFS } from '../utils/displayPrefs';
import * as soundEffects from '../utils/soundEffects';
import {
  _resetSoundThrottleForTests,
  type SoundPrefs,
} from '../utils/soundNotifications';
import { useAdminSounds, usePressSounds } from './useMatchSounds';

const PREFS: SoundPrefs = {
  soundNotifications: true,
  soundEvents: DEFAULT_DISPLAY_PREFS.soundEvents,
  soundWhen: 'background',
};

const message = (
  seq: number,
  sender: Power | null,
  extra: Partial<PressMessage> = {},
): PressMessage => ({
  id: `m${seq}`,
  seq,
  sender,
  anonymous: false,
  recipients: [],
  body: `message ${seq}`,
  sent_at: '2026-12-01T12:00:00+00:00',
  season: 'Spring',
  year: 1901,
  phase: 'Movement',
  orders: [],
  ...extra,
});

function openFeed(power: Power | null, messages: PressMessage[] = []): void {
  pressStore.open('mp_1', power);
  pressStore.setFeed('mp_1', { power, messages });
}

function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  });
}

let chimeSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  localStorage.clear();
  pressStore.reset();
  _resetSoundThrottleForTests();
  chimeSpy = vi
    .spyOn(soundEffects, 'playAttentionChime')
    .mockResolvedValue(true);
  setDocumentHidden(true);
});

afterEach(() => {
  setDocumentHidden(false);
  vi.restoreAllMocks();
});

describe('usePressSounds', () => {
  it('never chimes for the first read of a feed', () => {
    renderHook(() => usePressSounds(PREFS));
    openFeed('FRANCE', [
      message(1, 'ENGLAND'),
      message(2, null, { anonymous: true }),
    ]);
    expect(chimeSpy).not.toHaveBeenCalled();
  });

  it('plays the sound each arriving message calls for, once per kind', () => {
    renderHook(() => usePressSounds(PREFS));
    openFeed('FRANCE');
    pressStore.addMessages('mp_1', 'FRANCE', [
      message(1, 'ENGLAND', { recipients: ['FRANCE'] }),
      message(2, 'GERMANY', { recipients: ['FRANCE'] }),
      message(3, 'ITALY'),
    ]);
    expect(chimeSpy.mock.calls).toEqual([['dm'], ['public']]);
  });

  it('gives player B the anon sound, never a signed one, for A anonymous public message', () => {
    // A (England) posts anonymously. A's copy names A; B's (France's) does not.
    const aCopy = message(7, 'ENGLAND', { anonymous: true });
    const bCopy = message(7, null, { anonymous: true });

    // Player A: their own message never chimes them
    const a = renderHook(() => usePressSounds(PREFS));
    openFeed('ENGLAND');
    pressStore.addMessages('mp_1', 'ENGLAND', [aCopy]);
    expect(chimeSpy).not.toHaveBeenCalled();
    a.unmount();

    // Player B, in their own browser
    pressStore.reset();
    _resetSoundThrottleForTests();
    renderHook(() => usePressSounds(PREFS));
    openFeed('FRANCE');
    pressStore.addMessages('mp_1', 'FRANCE', [bCopy]);
    expect(chimeSpy.mock.calls).toEqual([['anon']]);
  });

  it('chimes a spectator only for the public box it is sent', () => {
    renderHook(() => usePressSounds(PREFS));
    openFeed(null);
    pressStore.addMessages('mp_1', null, [message(1, 'ITALY')]);
    expect(chimeSpy.mock.calls).toEqual([['public']]);
  });

  it('follows the latest settings without resubscribing', () => {
    const { rerender } = renderHook(({ prefs }) => usePressSounds(prefs), {
      initialProps: { prefs: PREFS },
    });
    openFeed('FRANCE');
    rerender({
      prefs: { ...PREFS, soundEvents: { ...PREFS.soundEvents, public: false } },
    });
    pressStore.addMessages('mp_1', 'FRANCE', [message(1, 'ITALY')]);
    expect(chimeSpy).not.toHaveBeenCalled();
  });
});

function entry(id: string, acknowledgedBy: string[] = []): AdminActionLogEntry {
  return {
    id,
    timestamp: '2026-12-01T12:00:00+00:00',
    actor: 'Host',
    season: 'Spring',
    year: 1901,
    phase: 'Movement',
    summary_lines: ['[ADMIN OVERRIDE] Rolled back.'],
    acknowledged_by: acknowledgedBy,
  };
}

function board(log: AdminActionLogEntry[], gameId = 'mp_1'): GameState {
  return {
    game_id: gameId,
    season: 'Spring',
    year: 1901,
    phase: 'Movement',
    scenario_id: 'standard',
    active_power: 'FRANCE',
    units: [],
    orders: {},
    ownership: {},
    finalized_powers: [],
    surrendered_powers: [],
    issues: [],
    turn_history: [],
    timer: null,
    admin_log: log,
  } as GameState;
}

const PLAYER: AuthUser = { id: 'user-b', email: null } as unknown as AuthUser;

describe('useAdminSounds', () => {
  function render(initial: GameState, sandboxGameId: string | null = null) {
    return renderHook(
      ({ gs, sbx }: { gs: GameState; sbx: string | null }) =>
        useAdminSounds({
          viewMode: 'multiplayer',
          gameState: gs,
          authUser: PLAYER,
          lockedPower: 'FRANCE',
          sandboxGameId: sbx,
          prefs: PREFS,
        }),
      { initialProps: { gs: initial, sbx: sandboxGameId } },
    );
  }

  it('chimes for a new unacknowledged entry, not for ones already there', () => {
    const { rerender } = render(board([entry('a')]));
    expect(chimeSpy).not.toHaveBeenCalled();
    rerender({ gs: board([entry('a'), entry('b')]), sbx: null });
    expect(chimeSpy.mock.calls).toEqual([['admin']]);
  });

  it('never chimes the host for their own action', () => {
    const { rerender } = render(board([]));
    // The server records the acting host as having acknowledged it
    rerender({ gs: board([entry('a', ['user-b', 'FRANCE'])]), sbx: null });
    expect(chimeSpy).not.toHaveBeenCalled();
  });

  it('never chimes on opening another match or inside a private sandbox', () => {
    const { rerender } = render(board([]));
    rerender({ gs: board([entry('x')], 'mp_2'), sbx: null });
    rerender({ gs: board([entry('x'), entry('y')], 'sbx_1'), sbx: 'sbx_1' });
    expect(chimeSpy).not.toHaveBeenCalled();
  });
});
