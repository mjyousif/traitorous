import { Users } from 'lucide-react';
import type React from 'react';
import { optionsInTier } from '../../../gameOptions/registry';
import type { GameOptionContext } from '../../../gameOptions/types';
import type { GameRules, Power } from '../../../types/diplomacy';
import { PowerPicker } from '../../lobby/PowerPicker';
import { NewGameSection, SectionField } from './NewGameSection';

export interface PlayersSectionProps {
  mapId: string;
  power: Power;
  onPowerChange: (power: Power) => void;
  rules: GameRules;
  context: GameOptionContext;
  onRuleChange: <K extends keyof GameRules>(
    key: K,
    value: GameRules[K],
  ) => void;
}

/**
 * Who plays which country: the country the host takes, and the registry's essential options
 * (which countries play at all). The other seats are claimed from the lobby.
 */
export const PlayersSection: React.FC<PlayersSectionProps> = ({
  mapId,
  power,
  onPowerChange,
  rules,
  context,
  onRuleChange,
}) => (
  <NewGameSection
    title="Players and countries"
    icon={<Users size={18} />}
    testId="new-game-players"
  >
    <SectionField label="Your country">
      <PowerPicker selected={power} onSelect={onPowerChange} mapId={mapId} />
    </SectionField>
    {optionsInTier('essential', context).map((option) => (
      <SectionField key={option.key} label={option.label}>
        <option.Control
          value={rules[option.key]}
          onChange={(value) => onRuleChange(option.key, value)}
          rules={rules}
          context={context}
        />
      </SectionField>
    ))}
  </NewGameSection>
);
