import {
  type RadioChoice,
  RadioOptionList,
} from '../../components/settings/SettingsControls';
import type { Assignment, GameRules } from '../../types/diplomacy';
import type { GameOptionControlProps, GameOptionDef } from '../types';

const LABELS: Record<Assignment, string> = {
  choose: 'Players choose',
  random: 'Random draw',
};

/** Each choice's description, tooltip, and chip detail. */
const DETAILS: Record<Assignment, string> = {
  choose: 'Each player picks a free country when they join.',
  random:
    'Players sign up to a pool. Countries are drawn at random when the game starts.',
};

const CHOICES: readonly RadioChoice<Assignment>[] = (
  ['choose', 'random'] as const
).map((value) => ({
  value,
  label: LABELS[value],
  description: DETAILS[value],
  testId: `assignment-${value}`,
}));

function AssignmentControl({
  value,
  onChange,
}: GameOptionControlProps<'assignment'>) {
  return (
    <RadioOptionList
      name="game-option-assignment"
      value={value}
      options={CHOICES}
      onChange={onChange}
      ariaLabel="Countries"
      testId="assignment"
    />
  );
}

function isAssignment(value: unknown): value is Assignment {
  return value === 'choose' || value === 'random';
}

/** Whether a match's countries are drawn at Start rather than picked (#318). */
export function drawsCountries(rules: GameRules | null | undefined): boolean {
  return rules?.assignment === 'random';
}

/** `GameRules.assignment`: whether players pick their countries or sign up to a draw (#318). */
export const assignmentOption: GameOptionDef<'assignment'> = {
  key: 'assignment',
  section: 'players',
  label: 'Countries',
  defaultValue: 'choose',
  isValue: isAssignment,
  Control: AssignmentControl,
  summarize: (rules: GameRules) =>
    drawsCountries(rules)
      ? { key: 'assignment', label: 'Random draw', detail: DETAILS.random }
      : null,
};
