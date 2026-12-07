import { describe, expect, it } from 'vitest';
import type { GameRules } from '../types/diplomacy';
import {
  defaultGameRules,
  GAME_OPTIONS,
  gameOptionList,
  optionsInTier,
  ruleChips,
  rulesProblem,
  sanitizeGameRules,
} from './registry';

const EUROPE = {
  mapId: 'europe_1901',
  powers: ['FRANCE', 'ENGLAND', 'GERMANY'] as const,
};

describe('the game options registry', () => {
  it('has one option per rule, under its own key', () => {
    const keys = Object.keys(defaultGameRules()).sort();
    expect(Object.keys(GAME_OPTIONS).sort()).toEqual(keys);
    for (const [key, option] of Object.entries(GAME_OPTIONS)) {
      expect(option.key).toBe(key);
    }
  });

  it("gives every option a default that is one of its own values, and a classic game's chip-free summary", () => {
    const rules = defaultGameRules();
    for (const option of gameOptionList()) {
      expect(option.isValue(option.defaultValue)).toBe(true);
      expect(option.summarize(rules, EUROPE)).toBeNull();
    }
    expect(ruleChips(rules, EUROPE)).toEqual([]);
    expect(rulesProblem(rules, EUROPE)).toBeNull();
  });

  it("defaults to a classic game, the backend's GameRules()", () => {
    expect(defaultGameRules()).toEqual({
      press: 'full',
      inactive_powers: [],
    } satisfies GameRules);
  });

  it('puts press among the variants', () => {
    expect(optionsInTier('variant', EUROPE).map((o) => o.key)).toContain(
      'press',
    );
    expect(optionsInTier('essential', EUROPE).map((o) => o.key)).not.toContain(
      'press',
    );
  });

  it('summarises a rule that differs from a classic game', () => {
    expect(ruleChips({ press: 'public', inactive_powers: [] }, EUROPE)).toEqual(
      [expect.objectContaining({ key: 'press', label: 'Public press only' })],
    );
    expect(ruleChips({ press: 'none', inactive_powers: [] }, EUROPE)).toEqual([
      expect.objectContaining({ key: 'press', label: 'No press' }),
    ]);
  });

  it('keeps only values an option takes from stored rules, and drops unknown keys', () => {
    expect(sanitizeGameRules({ press: 'none', invented: true })).toEqual({
      press: 'none',
      inactive_powers: [],
    });
    expect(
      sanitizeGameRules({ press: 'shouting', inactive_powers: [] }),
    ).toEqual(defaultGameRules());
    for (const junk of [null, undefined, 'full', 7, ['none']]) {
      expect(sanitizeGameRules(junk)).toEqual(defaultGameRules());
    }
  });
});
