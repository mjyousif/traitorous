import {
  SegmentedControl,
  type SegmentedOption,
} from '../../components/ui/SegmentedControl';
import type { GameRules, PressRule } from '../../types/diplomacy';
import type { GameOptionControlProps, GameOptionDef } from '../types';
import styles from './OptionControl.module.css';

const LABELS: Record<PressRule, string> = {
  full: 'Full press',
  public: 'Public only',
  none: 'No press',
};

/** Each choice's tooltip, and its chip's. */
const DETAILS: Record<PressRule, string> = {
  full: 'Players talk in the public box and in private threads.',
  public:
    'Players talk only in the public box, where everyone reads every message.',
  none: 'Nobody sends press until the game is over ("gunboat"), when the public box opens.',
};

const CHOICES: readonly SegmentedOption<PressRule>[] = (
  ['full', 'public', 'none'] as const
).map((value) => ({
  value,
  label: LABELS[value],
  title: DETAILS[value],
  testId: `press-rule-${value}`,
}));

function PressControl({ value, onChange }: GameOptionControlProps<'press'>) {
  return (
    <div className={styles.control}>
      <SegmentedControl
        value={value}
        options={CHOICES}
        onChange={onChange}
        ariaLabel="Press"
        tone="neutral"
        size="sm"
        testId="press-rule"
      />
    </div>
  );
}

function isPressRule(value: unknown): value is PressRule {
  return value === 'full' || value === 'public' || value === 'none';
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
          label: rules.press === 'public' ? 'Public press only' : 'No press',
          detail: DETAILS[rules.press],
        },
};
