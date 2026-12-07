import { describe, expect, it } from 'vitest';
import type { GameState, ProvinceInfo } from '../types/diplomacy';
import {
  buildPhaseSummary,
  centresOf,
  movementTurnsBetween,
  parseTurnKey,
  turnKeyOf,
} from './phaseSummary';

const sc = (id: string, name: string): ProvinceInfo =>
  ({ id, name, type: 'LAND', is_supply_center: true }) as ProvinceInfo;
const PROVINCES: Record<string, ProvinceInfo> = {
  SMY: sc('SMY', 'Smyrna'),
  BUL: sc('BUL', 'Bulgaria'),
  CON: sc('CON', 'Constantinople'),
  ANK: sc('ANK', 'Ankara'),
  BLA: { id: 'BLA', name: 'Black Sea', type: 'SEA' } as ProvinceInfo,
  ARM: { id: 'ARM', name: 'Armenia', type: 'LAND' } as ProvinceInfo,
};

const SPRING = { season: 'Spring', year: 1902, phase: 'Movement' };
const FALL = { season: 'Fall', year: 1902, phase: 'Movement' };

function board(over: Partial<GameState> = {}): GameState {
  return {
    game_id: 'mp_1',
    map_id: 'europe_1901',
    season: 'Fall',
    year: 1902,
    phase: 'Movement',
    units: [
      { id: 'TUR_F_ANK', power: 'TURKEY', unit_type: 'F', province: 'ANK' },
    ],
    orders: {},
    ownership: { CON: 'TURKEY', ANK: 'TURKEY', SMY: 'TURKEY', ARM: 'TURKEY' },
    finalized_powers: [],
    surrendered_powers: [],
    issues: [],
    turn_history: [],
    timer: null,
    ...over,
  } as unknown as GameState;
}

const summary = (over: Parameters<typeof buildPhaseSummary>[0]) =>
  buildPhaseSummary({ formatTime: () => '18:30', ...over });

describe('turn keys', () => {
  it('round-trips and refuses nonsense', () => {
    expect(parseTurnKey(turnKeyOf(SPRING))).toEqual(SPRING);
    expect(parseTurnKey('Spring|later|Movement')).toBeNull();
    expect(parseTurnKey('junk')).toBeNull();
  });

  it('counts a movement turn with its retreats and adjustments as one', () => {
    expect(movementTurnsBetween(SPRING, FALL)).toBe(1);
    expect(movementTurnsBetween(SPRING, { ...SPRING, phase: 'Retreats' })).toBe(
      1,
    );
    expect(
      movementTurnsBetween(
        { season: 'Fall', year: 1902, phase: 'Retreats' },
        { season: 'Winter', year: 1902, phase: 'Adjustments' },
      ),
    ).toBe(1);
    expect(movementTurnsBetween(SPRING, { ...SPRING, year: 1903 })).toBe(2);
    // A rollback is no advance.
    expect(movementTurnsBetween(FALL, SPRING)).toBe(0);
    expect(movementTurnsBetween(FALL, FALL)).toBe(0);
  });
});

describe('buildPhaseSummary', () => {
  it('names the resolved phase and counts only supply centres', () => {
    expect(centresOf(board(), 'TURKEY', PROVINCES)).toEqual([
      'ANK',
      'CON',
      'SMY',
    ]);
    expect(
      summary({
        from: SPRING,
        state: board(),
        viewerPower: 'TURKEY',
        previousCentres: ['ANK', 'CON', 'SMY'],
        provinces: PROVINCES,
      }),
    ).toEqual({
      title: 'Spring 1902 Movement resolved',
      body: 'Fall 1902 Movement: orders due.',
    });
  });

  it('tells the player which centres they gained and lost', () => {
    const { body } = summary({
      from: SPRING,
      state: board(),
      viewerPower: 'TURKEY',
      previousCentres: ['ANK', 'BUL', 'CON'],
      provinces: PROVINCES,
    });
    expect(body).toContain('You gained Smyrna and lost Bulgaria (3 centres).');
  });

  it('reports a dislodged unit and the retreat owed', () => {
    const { title, body } = summary({
      from: SPRING,
      state: board({
        phase: 'Retreats',
        season: 'Spring',
        units: [
          {
            id: 'TUR_F_BLA',
            power: 'TURKEY',
            unit_type: 'F',
            province: 'BLA',
            is_dislodged: true,
          },
        ],
      } as Partial<GameState>),
      viewerPower: 'TURKEY',
      previousCentres: null,
      provinces: PROVINCES,
    });
    expect(title).toBe('Spring 1902 Movement resolved');
    expect(body).toBe(
      'Your fleet in Black Sea was dislodged. Spring 1902 Retreats: 1 unit to retreat.',
    );
  });

  it.each([
    [2, 'Winter 1902 Adjustments: build 2.'],
    [-1, 'Winter 1902 Adjustments: disband 1.'],
  ])('says what Winter asks for (%i)', (count, line) => {
    const { body } = summary({
      from: FALL,
      state: board({
        season: 'Winter',
        phase: 'Adjustments',
        builds: { TURKEY: { count, homes: [] } },
      } as Partial<GameState>),
      viewerPower: 'TURKEY',
      previousCentres: null,
      provinces: PROVINCES,
    });
    expect(body).toBe(line);
  });

  it('gives the deadline while the clock runs', () => {
    const { body } = summary({
      from: SPRING,
      state: board({
        timer: { stage: 'running', deadline: 1_900_000_000 },
      } as Partial<GameState>),
      viewerPower: 'TURKEY',
      previousCentres: null,
      provinces: PROVINCES,
    });
    expect(body).toBe('Fall 1902 Movement: orders due by 18:30.');
  });

  it('gives a spectator the turn alone, and never uses another power as theirs', () => {
    expect(
      summary({
        from: SPRING,
        state: board({
          units: [
            {
              id: 'TUR_F_BLA',
              power: 'TURKEY',
              unit_type: 'F',
              province: 'BLA',
              is_dislodged: true,
            },
          ],
        } as Partial<GameState>),
        viewerPower: null,
        previousCentres: ['BUL'],
        provinces: PROVINCES,
      }),
    ).toEqual({ title: 'Spring 1902 Movement resolved', body: null });
  });

  it('sums up several turns at once after a long absence', () => {
    const { title } = summary({
      from: SPRING,
      state: board({ season: 'Spring', year: 1904 }),
      viewerPower: 'TURKEY',
      previousCentres: null,
      provinces: PROVINCES,
    });
    expect(title).toBe('4 turns resolved since Spring 1902 Movement');
  });

  it('announces the winner, and asks nothing more', () => {
    const { body } = summary({
      from: SPRING,
      state: board({ winner: 'TURKEY' } as Partial<GameState>),
      viewerPower: 'TURKEY',
      previousCentres: ['ANK', 'CON', 'SMY'],
      provinces: PROVINCES,
    });
    expect(body).toBe('Turkey wins the game.');
  });

  it('keeps a sandbox short', () => {
    expect(
      summary({
        from: SPRING,
        state: board(),
        viewerPower: 'TURKEY',
        previousCentres: ['BUL'],
        provinces: PROVINCES,
        sandbox: true,
      }),
    ).toEqual({ title: 'Resolved Spring 1902 Movement', body: null });
  });
});
