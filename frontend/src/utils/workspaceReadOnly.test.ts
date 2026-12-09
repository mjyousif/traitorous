import { describe, expect, it } from 'vitest';
import { isBoardReadOnly, isSeatSurrendered } from './workspaceReadOnly';

const LIVE = {
  viewingHistory: false,
  suggestionView: false,
  spectating: false,
  seatSurrendered: false,
  sandboxMode: false,
};

describe('isSeatSurrendered', () => {
  it('is true only for the seat the player holds', () => {
    const state = { surrendered_powers: ['ENGLAND'] };
    expect(isSeatSurrendered(state, 'ENGLAND')).toBe(true);
    expect(isSeatSurrendered(state, 'FRANCE')).toBe(false);
    expect(isSeatSurrendered(state, null)).toBe(false);
    expect(isSeatSurrendered({}, 'ENGLAND')).toBe(false);
  });
});

describe('isBoardReadOnly', () => {
  it('lets a seated player order the live board', () => {
    expect(isBoardReadOnly(LIVE)).toBe(false);
  });

  it('locks the board for a past turn, a suggestion or a spectator', () => {
    expect(isBoardReadOnly({ ...LIVE, viewingHistory: true })).toBe(true);
    expect(isBoardReadOnly({ ...LIVE, suggestionView: true })).toBe(true);
    expect(isBoardReadOnly({ ...LIVE, spectating: true })).toBe(true);
  });

  it('locks the live board for a surrendered seat, whose orders the server refuses', () => {
    expect(isBoardReadOnly({ ...LIVE, seatSurrendered: true })).toBe(true);
  });

  it("leaves a surrendered player's Hypothetical Mode copy to play with", () => {
    expect(
      isBoardReadOnly({ ...LIVE, seatSurrendered: true, sandboxMode: true }),
    ).toBe(false);
  });
});
