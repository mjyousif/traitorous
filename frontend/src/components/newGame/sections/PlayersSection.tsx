import type React from 'react';
import { NewGameSection } from './NewGameSection';
import { OptionFields, type OptionFieldsProps } from './OptionFields';
import styles from './PaceSection.module.css';

export interface PlayersSectionProps
  extends Omit<OptionFieldsProps, 'section'> {
  /** Warning shown beneath the Countries in play list when fewer than 2 countries play. */
  problem?: string | null;
}

/**
 * Who plays: whether countries are picked or drawn, which countries play at all, and when Start
 * opens. Nobody picks a country here, the host included: that happens in the waiting room.
 */
export const PlayersSection: React.FC<PlayersSectionProps> = ({
  problem,
  ...options
}) => (
  <NewGameSection title="Players and countries" testId="new-game-players">
    <OptionFields section="players" {...options} />
    {problem && (
      <p className={styles.problem} data-testid="new-game-problem">
        {problem}
      </p>
    )}
  </NewGameSection>
);
