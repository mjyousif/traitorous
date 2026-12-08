import { describe, expect, it } from 'vitest';
import type { MultiplayerGameSummary } from '../types/diplomacy';
import { adminCan, adminLevel } from './adminTiers';

const summary = (over: Partial<MultiplayerGameSummary>) =>
  ({ is_private: false, is_sandbox: false, ...over }) as MultiplayerGameSummary;

describe('admin tiers', () => {
  it("gives a public match's host the clock only, and a private match's host everything", () => {
    const pub = adminLevel(summary({}), 'multiplayer');
    expect(pub).toBe('clock');
    expect([
      adminCan(pub, 'clock'),
      adminCan(pub, 'turn'),
      adminCan(pub, 'board'),
    ]).toEqual([true, false, false]);
    const priv = adminLevel(summary({ is_private: true }), 'multiplayer');
    expect(priv).toBe('full');
    expect(adminCan(priv, 'board')).toBe(true);
  });

  it('leaves every tier to a sandbox or a board with no match', () => {
    expect(adminLevel(summary({ is_sandbox: true }), 'multiplayer')).toBe(
      'full',
    );
    expect(adminLevel(null, 'multiplayer')).toBe('full');
    expect(adminLevel(summary({}), 'sandbox')).toBe('full');
  });

  it('allows nothing at level none', () => {
    expect(adminCan('none', 'clock')).toBe(false);
  });
});
