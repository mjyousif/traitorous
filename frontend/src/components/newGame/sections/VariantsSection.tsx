import { Sparkles } from 'lucide-react';
import type React from 'react';
import { optionsInSection } from '../../../gameOptions/registry';
import { NewGameSection } from './NewGameSection';
import { OptionFields, type OptionFieldsProps } from './OptionFields';

export type VariantsSectionProps = Omit<OptionFieldsProps, 'section'>;

/** The variant rules, drawn from the options registry (`gameOptions/registry.ts`). */
export const VariantsSection: React.FC<VariantsSectionProps> = (props) => {
  if (optionsInSection('variants', props.context).length === 0) return null;
  return (
    <NewGameSection
      title="Variants"
      icon={<Sparkles size={18} />}
      quiet
      testId="new-game-variants"
    >
      <OptionFields section="variants" {...props} />
    </NewGameSection>
  );
};
