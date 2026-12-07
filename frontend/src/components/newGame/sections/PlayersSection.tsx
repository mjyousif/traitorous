import { Users } from 'lucide-react';
import type React from 'react';
import { drawsCountries } from '../../../gameOptions/options/assignment';
import type { Power } from '../../../types/diplomacy';
import { PowerPicker } from '../../lobby/PowerPicker';
import { NewGameSection, SectionField } from './NewGameSection';
import { OptionFields, type OptionFieldsProps } from './OptionFields';

export interface PlayersSectionProps
  extends Omit<OptionFieldsProps, 'section'> {
  power: Power;
  onPowerChange: (power: Power) => void;
}

/**
 * Who plays: whether countries are picked or drawn, the country the host takes (none in a draw),
 * which countries play at all, and when Start opens.
 */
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
    <OptionFields section="players" only={['assignment']} {...options} />
    {!drawsCountries(options.rules) && (
      <SectionField label="Your country">
        <PowerPicker
          selected={power}
          onSelect={onPowerChange}
          mapId={options.context.mapId}
        />
      </SectionField>
    )}
    <OptionFields section="players" except={['assignment']} {...options} />
  </NewGameSection>
);
