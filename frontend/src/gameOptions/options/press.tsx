import {
  type RadioChoice,
  RadioOptionList,
} from '../../components/settings/SettingsControls';
import type { GameRules, PressRule } from '../../types/diplomacy';
import type { GameOptionControlProps, GameOptionDef } from '../types';

const LABELS: Record<PressRule, string> = {
  full: 'Full press',
  public: 'Public only',
  none: 'No press',
  quiet: 'Quiet phases',
};

/** Each non-classic rule as a chip. */
const CHIPS: Record<PressRule, string> = {
  ...LABELS,
  public: 'Public press only',
};

/** Each choice's description, tooltip, and chip detail. */
const DETAILS: Record<PressRule, string> = {
  full: 'Players can message publicly and privately.',
  public: 'Only the public box is open.',
  none: 'No press until the game ends.',
  quiet: 'Full press during order turns, none during retreats and builds.',
};

const CHOICES: readonly RadioChoice<PressRule>[] = (
  ['full', 'quiet', 'public', 'none'] as const
).map((value) => ({
  value,
  label: LABELS[value],
  description: DETAILS[value],
  testId: `press-rule-${value}`,
}));

function PressControl({ value, onChange }: GameOptionControlProps<'press'>) {
  return (
    <RadioOptionList
      name="game-option-press"
      value={value}
      options={CHOICES}
      onChange={onChange}
      ariaLabel="Press"
      testId="press-rule"
    />
  );
}

function isPressRule(value: unknown): value is PressRule {
  return typeof value === 'string' && Object.hasOwn(LABELS, value);
}

/** `GameRules.press`: which press players may send while the match is on. */
export const pressOption: GameOptionDef<'press'> = {
  key: 'press',
  section: 'variants',
  label: 'Press',
  defaultValue: 'full',
  isValue: isPressRule,
  Control: PressControl,
  summarize: (rules: GameRules) =>
    rules.press === 'full'
      ? null
      : {
          key: 'press',
          label: CHIPS[rules.press],
          detail: DETAILS[rules.press],
        },
};
