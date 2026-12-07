import { Users } from 'lucide-react';
import type React from 'react';
import type { Power } from '../../../types/diplomacy';
import { PowerPicker } from '../../lobby/PowerPicker';
import { NewGameSection, SectionField } from './NewGameSection';
import { OptionFields, type OptionFieldsProps } from './OptionFields';

export interface PlayersSectionProps
  extends Omit<OptionFieldsProps, 'section'> {
  power: Power;
  onPowerChange: (power: Power) => void;
}

/** Who plays: the country the host takes, which countries play at all, and when Start opens. */
export const PlayersSection: React.FC<PlayersSectionProps> = ({
  power,
  onPowerChange,
  ...options
}) => (
  <NewGameSection
    title="Players and countries"
    icon={<Users size={18} />}
    testId="new-game-players"
  >
    <SectionField label="Your country">
      <PowerPicker
        selected={power}
        onSelect={onPowerChange}
        mapId={options.context.mapId}
      />
    </SectionField>
    <OptionFields section="players" {...options} />
  </NewGameSection>
);
