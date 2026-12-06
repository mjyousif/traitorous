import { Users } from 'lucide-react';
import type React from 'react';
import type { Power } from '../../../types/diplomacy';
import { PowerPicker } from '../../lobby/PowerPicker';
import { NewGameSection, SectionField } from './NewGameSection';

export interface PlayersSectionProps {
  mapId: string;
  power: Power;
  onPowerChange: (power: Power) => void;
}

/** Who plays which country. For now, the country the host takes; the others are claimed from the lobby. */
export const PlayersSection: React.FC<PlayersSectionProps> = ({
  mapId,
  power,
  onPowerChange,
}) => (
  <NewGameSection
    title="Players and countries"
    icon={<Users size={18} />}
    testId="new-game-players"
  >
    <SectionField label="Your country">
      <PowerPicker selected={power} onSelect={onPowerChange} mapId={mapId} />
    </SectionField>
  </NewGameSection>
);
