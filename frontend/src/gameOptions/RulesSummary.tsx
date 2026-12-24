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
  /** Render active rules as plain comma-separated text instead of pill chips. */
  plain?: boolean;
}

/** A match's rules as chips (or plain text when `plain` is set): one per non-classic rule. */
export const RulesSummary: React.FC<RulesSummaryProps> = ({
  rules,
  context,
  classicLabel,
  plain = false,
}) => {
  const chips = ruleChips(rules, context);
  if (chips.length === 0) {
    return classicLabel ? (
      <span className={styles.classic} data-testid="rules-summary-classic">
        {classicLabel}
      </span>
    ) : null;
  }
  if (plain) {
    return (
      <span className={styles.classic} data-testid="rules-summary-plain">
        {chips.map((c) => c.label).join(', ')}
      </span>
    );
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
