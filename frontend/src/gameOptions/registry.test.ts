import { describe, expect, it } from 'vitest';
import type { GameRules } from '../types/diplomacy';
import {
  defaultGameRules,
  GAME_OPTIONS,
  gameOptionList,
  optionsInSection,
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
      start_unlock: 'two_players',
      inactive_powers: [],
      assignment: 'choose',
      starting_forces: 'standard',
      end_year: null,
    } satisfies GameRules);
  });

  it('puts press, the end year and starting forces among the variants, and the draw, countries and start rule with the players', () => {
    expect(optionsInSection('variants', EUROPE).map((o) => o.key)).toEqual([
      'press',
      'end_year',
      'starting_forces',
    ]);
    expect(optionsInSection('players', EUROPE).map((o) => o.key)).toEqual([
      'assignment',
      'inactive_powers',
      'start_unlock',
    ]);
  });

  it('summarizes a rule that differs from a classic game', () => {
    expect(
      ruleChips({ ...defaultGameRules(), press: 'public' }, EUROPE),
    ).toEqual([
      expect.objectContaining({ key: 'press', label: 'Public press only' }),
    ]);
    expect(ruleChips({ ...defaultGameRules(), press: 'none' }, EUROPE)).toEqual(
      [expect.objectContaining({ key: 'press', label: 'No press' })],
    );
  });

  it('summarizes quiet phases and an end year', () => {
    expect(
      ruleChips(
        { ...defaultGameRules(), press: 'quiet', end_year: 1907 },
        EUROPE,
      ).map((c) => c.label),
    ).toEqual(['Quiet phases', 'Ends in 1907']);
  });

  it('refuses an end year the map does not reach, once the map is known', () => {
    const rules = { ...defaultGameRules(), end_year: 1850 };
    expect(rulesProblem(rules, { ...EUROPE, startYear: 1901 })).toMatch(/1850/);
    expect(rulesProblem(rules, { ...EUROPE, startYear: 1830 })).toBeNull();
    expect(sanitizeGameRules({ end_year: 'soon' }).end_year).toBeNull();
  });

  it('summarizes a start that waits for every seat', () => {
    expect(
      ruleChips({ ...defaultGameRules(), start_unlock: 'full' }, EUROPE),
    ).toEqual([
      expect.objectContaining({
        key: 'start_unlock',
        label: 'Starts with every seat filled',
      }),
    ]);
  });

  it('keeps only values an option takes from stored rules, and drops unknown keys', () => {
    expect(sanitizeGameRules({ press: 'none', invented: true })).toEqual({
      press: 'none',
      start_unlock: 'two_players',
      inactive_powers: [],
      assignment: 'choose',
      starting_forces: 'standard',
      end_year: null,
    });
    expect(sanitizeGameRules({ start_unlock: 'whenever' })).toEqual(
      defaultGameRules(),
    );
    expect(sanitizeGameRules({ press: 'shouting' })).toEqual(
      defaultGameRules(),
    );
    for (const junk of [null, undefined, 'full', 7, ['none']]) {
      expect(sanitizeGameRules(junk)).toEqual(defaultGameRules());
    }
  });
});
