import type React from 'react';
import { NewGameSection } from './NewGameSection';
import { OptionFields, type OptionFieldsProps } from './OptionFields';

export type PlayersSectionProps = Omit<OptionFieldsProps, 'section'>;

/**
 * Who plays: whether countries are picked or drawn, which countries play at all, and when Start
 * opens. Nobody picks a country here, the host included: that happens in the waiting room.
 */
export const PlayersSection: React.FC<PlayersSectionProps> = (options) => (
  <NewGameSection title="Players and countries" testId="new-game-players">
    <OptionFields section="players" {...options} />
  </NewGameSection>
);
