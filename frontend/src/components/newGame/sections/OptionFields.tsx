import type React from 'react';
import { optionsInSection } from '../../../gameOptions/registry';
import type {
  GameOptionContext,
  GameOptionSection,
} from '../../../gameOptions/types';
import type { GameRules } from '../../../types/diplomacy';
import { SectionField } from './NewGameSection';

export interface OptionFieldsProps {
  section: GameOptionSection;
  rules: GameRules;
  context: GameOptionContext;
  onRuleChange: <K extends keyof GameRules>(
    key: K,
    value: GameRules[K],
  ) => void;
}

/** The options registry's controls for one card of the page (`gameOptions/registry.ts`). */
export const OptionFields: React.FC<OptionFieldsProps> = ({
  section,
  rules,
  context,
  onRuleChange,
}) => (
  <>
    {optionsInSection(section, context)
      .filter((option) => !option.isMoot?.(rules))
      .map((option) => (
        <SectionField key={option.key} label={option.label}>
          <option.Control
            value={rules[option.key]}
            onChange={(value) => onRuleChange(option.key, value)}
            rules={rules}
            context={context}
          />
        </SectionField>
      ))}
  </>
);
