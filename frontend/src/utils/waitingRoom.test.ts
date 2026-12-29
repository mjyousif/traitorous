import { describe, expect, it } from 'vitest';
import type {
  GameParticipant,
  MultiplayerGameSummary,
} from '../types/diplomacy';
import { drawPending, startProblem } from './waitingRoom';

const seat = (power: string): GameParticipant => ({
  user_id: '',
  display_name: power,
  power,
  joined_at: '2026-12-07T00:00:00Z',
});

const room = (
  powers: string[],
  startUnlock: 'two_players' | 'full' = 'two_players',
): MultiplayerGameSummary => ({
  game_id: 'mp_room',
  name: 'Room',
  status: 'pregame',
  season: 'Spring',
  year: 1901,
  phase: 'Movement',
  created_by: 'Ada',
  created_at: '2026-12-07T00:00:00Z',
  participants: Object.fromEntries(powers.map((p) => [p, seat(p)])),
  finalized_powers: [],
  is_sandbox: false,
  rules: {
    press: 'full',
    start_unlock: startUnlock,
    inactive_powers: [],
    assignment: 'choose',
    starting_forces: 'standard',
    end_year: null,
  },
});

describe('startProblem', () => {
  it('needs two players', () => {
    expect(startProblem(room(['FRANCE']), 7)).toBe(
      'A game needs at least two players to start.',
    );
    expect(startProblem(room(['FRANCE', 'ITALY']), 7)).toBeNull();
  });

  it('waits for every country under the full-table rule', () => {
    expect(startProblem(room(['FRANCE', 'ITALY'], 'full'), 7)).toBe(
      'This game starts once every country has a player (2 of 7).',
    );
    expect(
      startProblem(room(['FRANCE', 'ITALY', 'ENGLAND'], 'full'), 3),
    ).toBeNull();
  });
});

describe('a random draw', () => {
  const draw = (
    powers: string[],
    status = 'pregame',
  ): MultiplayerGameSummary => {
    const r = room(powers, 'full');
    return {
      ...r,
      status: status as MultiplayerGameSummary['status'],
      rules: {
        ...(r.rules as NonNullable<typeof r.rules>),
        assignment: 'random',
        starting_forces: 'standard',
        end_year: null,
      },
    };
  };

  it('is pending only in the waiting room', () => {
    expect(drawPending(draw(['FRANCE']))).toBe(true);
    expect(drawPending(draw(['FRANCE'], 'active'))).toBe(false);
    expect(drawPending(room(['FRANCE']))).toBe(false);
  });

  it('needs a full pool to start', () => {
    expect(startProblem(draw(['FRANCE', 'ITALY']), 3)).toBe(
      'The draw needs a full pool (2 of 3 signed up).',
    );
    expect(startProblem(draw(['FRANCE', 'ITALY', 'RUSSIA']), 3)).toBeNull();
  });
});
