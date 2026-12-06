import { describe, expect, it } from 'vitest';
import type { GameState } from '../../types/diplomacy';
import { activeDrawProposal } from './useDrawPanel';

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
