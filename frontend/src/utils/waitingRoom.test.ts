import { describe, expect, it } from 'vitest';
import type {
  GameParticipant,
  MultiplayerGameSummary,
} from '../types/diplomacy';
import { startProblem } from './waitingRoom';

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
  rules: { press: 'full', start_unlock: startUnlock, inactive_powers: [] },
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
