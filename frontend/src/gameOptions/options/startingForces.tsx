import {
  SegmentedControl,
  type SegmentedOption,
} from '../../components/ui/SegmentedControl';
import type { GameRules, StartingForces } from '../../types/diplomacy';
import type { GameOptionControlProps, GameOptionDef } from '../types';
import styles from './OptionControl.module.css';

const LABELS: Record<StartingForces, string> = {
  standard: 'Standard',
  choose: 'Players pick',
};

/** Each choice's tooltip, and its chip's. */
const DETAILS: Record<StartingForces, string> = {
  standard: "Every country starts with the map's usual units.",
  choose:
    'The game opens with a Setup turn: each player secretly builds an army or fleet in every home centre, or leaves one empty. A centre left unpicked gets its usual unit.',
};

const CHOICES: readonly SegmentedOption<StartingForces>[] = (
  ['standard', 'choose'] as const
).map((value) => ({
  value,
  label: LABELS[value],
  title: DETAILS[value],
  testId: `starting-forces-${value}`,
}));

function StartingForcesControl({
  value,
  onChange,
}: GameOptionControlProps<'starting_forces'>) {
  return (
    <div className={styles.control}>
      <SegmentedControl
        value={value}
        options={CHOICES}
        onChange={onChange}
        ariaLabel="Starting forces"
        testId="starting-forces"
      />
    </div>
  );
}

function isStartingForces(value: unknown): value is StartingForces {
  return value === 'standard' || value === 'choose';
}

/** `GameRules.starting_forces` (#293): the usual units, or each player's own in a Setup turn. */
export const startingForcesOption: GameOptionDef<'starting_forces'> = {
  key: 'starting_forces',
  section: 'variants',
  label: 'Starting forces',
  defaultValue: 'standard',
  isValue: isStartingForces,
  Control: StartingForcesControl,
  summarize: (rules: GameRules) =>
    rules.starting_forces === 'standard'
      ? null
      : {
          key: 'starting_forces',
          label: 'Players pick starting units',
          detail: DETAILS.choose,
        },
};
