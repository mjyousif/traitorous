import type React from 'react';
import type { GameRules, Power } from '../types/diplomacy';

/** What an option may depend on: the map the match is played on and its powers. */
export interface GameOptionContext {
  mapId: string;
  powers: readonly Power[];
  /** The host's own country on the new game page, which always plays. None when countries are drawn. */
  hostPower?: Power;
}

/** One of a match's rules as a summary shows it, e.g. "Public press only". */
export interface RuleChip {
  key: keyof GameRules;
  label: string;
  /** The rule spelled out, for a tooltip and screen readers. */
  detail: string;
}

export interface GameOptionControlProps<K extends keyof GameRules> {
  value: GameRules[K];
  onChange: (value: GameRules[K]) => void;
  rules: GameRules;
  context: GameOptionContext;
}

/**
 * One option of the new game page. The page draws its `Control`, and every summary of a match's
 * rules (the page's At a glance, and later the waiting room and the lobby) is built from
 * `summarize`, so an option is added in one place.
 */
export interface GameOptionDef<K extends keyof GameRules> {
  key: K;
  /** The card of the new game page the option sits in. */
  section: GameOptionSection;
  /** The field's label. The page shows no explanation under it: a control says what each choice does in its tooltip. */
  label: string;
  /** The classic value: how games played before the option existed (the backend's default). */
  defaultValue: GameRules[K];
  /** Whether a value read back from storage is one this option takes. */
  isValue: (value: unknown) => value is GameRules[K];
  Control: React.ComponentType<GameOptionControlProps<K>>;
  /** The rule as a summary chip, or null when it is the classic default. */
  summarize: (rules: GameRules, context: GameOptionContext) => RuleChip | null;
  /** Why the match cannot be created with this value on this map, or null. */
  validate?: (rules: GameRules, context: GameOptionContext) => string | null;
  /** Whether another rule makes this one moot, so the page hides its control (a draw always needs a full pool). */
  isMoot?: (rules: GameRules) => boolean;
  /** Whether the option applies on this map at all; it is hidden when not. */
  isAvailable?: (context: GameOptionContext) => boolean;
}

/** The new game page's cards that hold options: Players and countries, and Variants. */
export type GameOptionSection = 'players' | 'variants';

/** The registry: exactly one option per field of `GameRules`, which the compiler checks. */
export type GameOptionRegistry = {
  [K in keyof GameRules]: GameOptionDef<K>;
};
