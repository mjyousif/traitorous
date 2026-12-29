import type { GameRules } from '../types/diplomacy';
import { assignmentOption } from './options/assignment';
import { countriesOption } from './options/countries';
import { endYearOption } from './options/endYear';
import { pressOption } from './options/press';
import { startingForcesOption } from './options/startingForces';
import { startUnlockOption } from './options/startUnlock';
import type {
  GameOptionContext,
  GameOptionDef,
  GameOptionRegistry,
  GameOptionSection,
  RuleChip,
} from './types';

/**
 * Every option of the new game page, one per field of `GameRules`. Adding an option is a field
 * with a classic default on `GameRules` (backend and `types/diplomacy.ts`), its check and
 * enforcement on the server, and an entry here. The order here is the order on the page.
 */
export const GAME_OPTIONS: GameOptionRegistry = {
  assignment: assignmentOption,
  inactive_powers: countriesOption,
  start_unlock: startUnlockOption,
  press: pressOption,
  end_year: endYearOption,
  starting_forces: startingForcesOption,
};

/**
 * An option with its key's type erased, so options of different value types share one list.
 * Each entry of `GAME_OPTIONS` is checked against its own key's type, and an option's control
 * is only ever handed its own key's value.
 */
export type AnyGameOptionDef = GameOptionDef<keyof GameRules>;

/** The options in page order. */
export function gameOptionList(): AnyGameOptionDef[] {
  return Object.values(GAME_OPTIONS) as unknown as AnyGameOptionDef[];
}

/** The options of one card of the page that apply on this map, in page order. */
export function optionsInSection(
  section: GameOptionSection,
  context: GameOptionContext,
): AnyGameOptionDef[] {
  return gameOptionList().filter(
    (option) =>
      option.section === section && (option.isAvailable?.(context) ?? true),
  );
}

/** A classic game: every option at its default. */
export function defaultGameRules(): GameRules {
  return Object.fromEntries(
    gameOptionList().map((option) => [option.key, option.defaultValue]),
  ) as unknown as GameRules;
}

/**
 * Rules read back from somewhere a player can edit (`localStorage`). Every value an option does
 * not take falls back to its default, and anything that is no option is dropped.
 */
export function sanitizeGameRules(raw: unknown): GameRules {
  const candidate = (raw && typeof raw === 'object' ? raw : {}) as Record<
    string,
    unknown
  >;
  return Object.fromEntries(
    gameOptionList().map((option) => [
      option.key,
      option.isValue(candidate[option.key])
        ? candidate[option.key]
        : option.defaultValue,
    ]),
  ) as unknown as GameRules;
}

/** The rules that differ from a classic game, as summary chips in page order. */
export function ruleChips(
  rules: GameRules,
  context: GameOptionContext,
): RuleChip[] {
  return optionsAppliedTo(context)
    .map((option) => option.summarize(rules, context))
    .filter((chip): chip is RuleChip => chip !== null);
}

/** The first reason these rules cannot be used on this map, or null. */
export function rulesProblem(
  rules: GameRules,
  context: GameOptionContext,
): string | null {
  for (const option of optionsAppliedTo(context)) {
    const problem = option.validate?.(rules, context);
    if (problem) return problem;
  }
  return null;
}

function optionsAppliedTo(context: GameOptionContext): AnyGameOptionDef[] {
  return gameOptionList().filter(
    (option) => option.isAvailable?.(context) ?? true,
  );
}
