import type React from 'react';
import type { GameRules } from '../types/diplomacy';
import styles from './RulesSummary.module.css';
import { ruleChips } from './registry';
import type { GameOptionContext } from './types';

export interface RulesSummaryProps {
  rules: GameRules;
  context: GameOptionContext;
  /** Shown when every rule is the classic one. Omit to show nothing then. */
  classicLabel?: string;
}

/** A match's rules as chips: one per rule that differs from a classic game. */
export const RulesSummary: React.FC<RulesSummaryProps> = ({
  rules,
  context,
  classicLabel,
}) => {
  const chips = ruleChips(rules, context);
  if (chips.length === 0) {
    return classicLabel ? (
      <span className={styles.classic} data-testid="rules-summary-classic">
        {classicLabel}
      </span>
    ) : null;
  }
  return (
    <ul className={styles.chips} aria-label="Match rules">
      {chips.map((chip) => (
        <li
          key={chip.key}
          className={styles.chip}
          title={chip.detail}
          data-testid={`rule-chip-${chip.key}`}
        >
          {chip.label}
        </li>
      ))}
    </ul>
  );
};
