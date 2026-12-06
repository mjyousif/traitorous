import { Sparkles } from 'lucide-react';
import type React from 'react';
import { optionsInTier } from '../../../gameOptions/registry';
import type { GameOptionContext } from '../../../gameOptions/types';
import type { GameRules } from '../../../types/diplomacy';
import { NewGameSection, SectionField } from './NewGameSection';

export interface VariantsSectionProps {
  rules: GameRules;
  context: GameOptionContext;
  onRuleChange: <K extends keyof GameRules>(
    key: K,
    value: GameRules[K],
  ) => void;
}

/** The variant rules, drawn from the options registry (`gameOptions/registry.ts`). */
export const VariantsSection: React.FC<VariantsSectionProps> = ({
  rules,
  context,
  onRuleChange,
}) => {
  const options = optionsInTier('variant', context);
  if (options.length === 0) return null;
  return (
    <NewGameSection
      title="Variants"
      icon={<Sparkles size={18} />}
      quiet
      testId="new-game-variants"
    >
      {options.map((option) => (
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
};
