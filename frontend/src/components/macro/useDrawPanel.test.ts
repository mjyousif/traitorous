import { describe, expect, it } from 'vitest';
import type { GameState, MultiplayerGameSummary } from '../../types/diplomacy';
import { activeDrawProposal, remainingDrawPowers } from './useDrawPanel';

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
        ITALY: { power: 'ITALY', surrendered: true },
        RUSSIA: { power: 'RUSSIA' },
      },
    } as unknown as MultiplayerGameSummary;
    const game = state({
      surrendered_powers: [],
      // Turkey has no centres left but still a unit; Russia has neither.
      units: [{ power: 'TURKEY' }, { power: 'FRANCE' }],
    } as unknown as Partial<GameState>);
    // Germany holds centres but has no player, so it has no vote either.
    const centers = { FRANCE: 10, ENGLAND: 8, ITALY: 4, GERMANY: 5 };
    expect(remainingDrawPowers(game, summary, centers)).toEqual([
      'FRANCE',
      'ENGLAND',
      'TURKEY',
    ]);
  });
});
