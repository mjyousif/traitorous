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
  /** Only these options of the card, when given: a card may place its own fields between them. */
  only?: readonly (keyof GameRules)[];
  /** Leaves these options of the card out. */
  except?: readonly (keyof GameRules)[];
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
  only,
  except,
  onRuleChange,
}) => (
  <>
    {optionsInSection(section, context)
      .filter(
        (option) =>
          (!only || only.includes(option.key)) &&
          !except?.includes(option.key) &&
          !option.isMoot?.(rules),
      )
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
