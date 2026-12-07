import { describe, expect, it } from 'vitest';
import type { AuthUser } from '../types/diplomacy';
import { defaultPace } from './gamePace';
import {
  createGameBody,
  defaultDraft,
  draftProblem,
  MAX_GAME_NAME_LENGTH,
  MAX_PASSCODE_LENGTH,
  sanitizeRememberedSettings,
  sanitizeStoredDraft,
} from './newGameDraft';

const POWERS = ['FRANCE', 'ENGLAND'] as const;
const CONTEXT = { mapId: 'europe_1901', powers: POWERS };
const USER = { id: 'u1', email: null, displayName: 'Ada' } as AuthUser;

describe('a new game draft', () => {
  it('starts as a classic public game on the first power', () => {
    expect(defaultDraft(POWERS)).toEqual({
      name: '',
      mapId: 'europe_1901',
      isPrivate: false,
      passcode: '',
      power: 'FRANCE',
      pace: defaultPace(),
      rules: {
        press: 'full',
        start_unlock: 'two_players',
        inactive_powers: [],
        assignment: 'choose',
      },
    });
  });

  it('says what stops it being created', () => {
    const ok = defaultDraft(POWERS);
    expect(draftProblem(ok, CONTEXT)).toBeNull();
    expect(draftProblem({ ...ok, isPrivate: true }, CONTEXT)).toBe(
      'A private game needs a passcode.',
    );
    expect(
      draftProblem({ ...ok, isPrivate: true, passcode: '   ' }, CONTEXT),
    ).toBe('A private game needs a passcode.');
    expect(
      draftProblem(
        { ...ok, name: 'x'.repeat(MAX_GAME_NAME_LENGTH + 1) },
        CONTEXT,
      ),
    ).toMatch(/at most/);
    expect(
      draftProblem(
        {
          ...ok,
          isPrivate: true,
          passcode: 'p'.repeat(MAX_PASSCODE_LENGTH + 1),
        },
        CONTEXT,
      ),
    ).toMatch(/at most/);
    expect(draftProblem({ ...ok, power: 'TURKEY' }, CONTEXT)).toBe(
      'Pick a country to play.',
    );
    const live = { ...ok.pace, mode: 'live' as const };
    expect(
      draftProblem(
        { ...ok, pace: { ...live, live: { ...live.live, votes: [10, 20] } } },
        CONTEXT,
      ),
    ).toBe('Pick 3 vote lengths for a live game.');
  });

  it('builds the create request, naming a nameless game and sending a passcode only when private', () => {
    const draft = { ...defaultDraft(POWERS), passcode: 'stale' };
    expect(createGameBody(draft, USER, "Ada's Game")).toEqual({
      name: "Ada's Game",
      map_id: 'europe_1901',
      creator_power: 'FRANCE',
      user_id: 'u1',
      display_name: 'Ada',
      is_private: false,
      passcode: null,
      clock: {
        mode: 'long',
        vote_minutes: [15, 20, 30],
        movement_minutes: 3 * 1440,
        retreat_minutes: 1440,
        adjustment_minutes: 1440,
        vote_window_seconds: 60,
      },
      rules: {
        press: 'full',
        start_unlock: 'two_players',
        inactive_powers: [],
        assignment: 'choose',
      },
    });
    const priv = {
      ...draft,
      name: ' Vienna ',
      isPrivate: true,
      passcode: ' pw ',
      rules: {
        press: 'none' as const,
        start_unlock: 'two_players' as const,
        inactive_powers: [],
        assignment: 'choose' as const,
      },
    };
    expect(createGameBody(priv, USER, 'unused')).toMatchObject({
      name: 'Vienna',
      is_private: true,
      passcode: 'pw',
      rules: {
        press: 'none',
        start_unlock: 'two_players',
        inactive_powers: [],
        assignment: 'choose',
      },
    });
  });

  it('keeps only well-formed remembered settings', () => {
    expect(
      sanitizeRememberedSettings({
        mapId: 'europe_1901',
        isPrivate: true,
        power: 'ITALY',
        rules: {
          press: 'public',
          start_unlock: 'two_players',
          inactive_powers: [],
          assignment: 'choose',
        },
        name: 'not remembered',
        passcode: 'never',
      }),
    ).toEqual({
      mapId: 'europe_1901',
      isPrivate: true,
      power: 'ITALY',
      pace: defaultPace(),
      rules: {
        press: 'public',
        start_unlock: 'two_players',
        inactive_powers: [],
        assignment: 'choose',
      },
    });
    expect(
      sanitizeRememberedSettings({
        mapId: '../../etc',
        isPrivate: 'yes',
        power: '<script>',
        rules: 'all',
        pace: { mode: 'weekly' },
      }),
    ).toEqual({
      pace: defaultPace(),
      rules: {
        press: 'full',
        start_unlock: 'two_players',
        inactive_powers: [],
        assignment: 'choose',
      },
    });
    expect(sanitizeRememberedSettings(null)).toEqual({});
    expect(sanitizeRememberedSettings([1, 2])).toEqual({});
  });

  it('keeps a stored draft name, cut to the longest the server takes', () => {
    const stored = sanitizeStoredDraft({
      name: 'x'.repeat(200),
      power: 'ITALY',
    });
    expect(stored.name).toHaveLength(MAX_GAME_NAME_LENGTH);
    expect(stored.power).toBe('ITALY');
    expect(stored).not.toHaveProperty('passcode');
  });

  it('sends no country for a draw, which always waits for a full pool', () => {
    const draft = defaultDraft(POWERS);
    const body = createGameBody(
      {
        ...draft,
        rules: { ...draft.rules, assignment: 'random' },
      },
      USER,
      'unused',
    );
    expect(body).not.toHaveProperty('creator_power');
    expect(body.rules).toMatchObject({
      assignment: 'random',
      start_unlock: 'full',
    });
  });
});
