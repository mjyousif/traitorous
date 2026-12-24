import {
  type RadioChoice,
  RadioOptionList,
} from '../../components/settings/SettingsControls';
import type { GameRules, StartingForces } from '../../types/diplomacy';
import type { GameOptionControlProps, GameOptionDef } from '../types';

const LABELS: Record<StartingForces, string> = {
  standard: 'Standard',
  choose: 'Players pick',
};

/** Each choice's description, tooltip, and chip detail. */
const DETAILS: Record<StartingForces, string> = {
  standard: "Every country starts with the map's usual units.",
  choose:
    'Starts with a Setup turn where each player picks armies or fleets for their home centres.',
};

const CHOICES: readonly RadioChoice<StartingForces>[] = (
  ['standard', 'choose'] as const
).map((value) => ({
  value,
  label: LABELS[value],
  description: DETAILS[value],
  testId: `starting-forces-${value}`,
}));

function StartingForcesControl({
  value,
  onChange,
}: GameOptionControlProps<'starting_forces'>) {
  return (
    <RadioOptionList
      name="game-option-starting-forces"
      value={value}
      options={CHOICES}
      onChange={onChange}
      ariaLabel="Starting forces"
      testId="starting-forces"
    />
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
