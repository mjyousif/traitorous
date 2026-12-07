import {
  SegmentedControl,
  type SegmentedOption,
} from '../../components/ui/SegmentedControl';
import type { GameRules, StartUnlock } from '../../types/diplomacy';
import type { GameOptionControlProps, GameOptionDef } from '../types';
import { drawsCountries } from './assignment';
import styles from './OptionControl.module.css';

const LABELS: Record<StartUnlock, string> = {
  two_players: 'Any time with 2+ players',
  full: 'Once every seat is filled',
};

/** Each choice's tooltip, and its chip's. */
export const START_UNLOCK_DETAILS: Record<StartUnlock, string> = {
  two_players:
    'You can start the game from the waiting room as soon as a second player joins.',
  full: 'You can start the game from the waiting room once every country has a player.',
};

const CHOICES: readonly SegmentedOption<StartUnlock>[] = (
  ['two_players', 'full'] as const
).map((value) => ({
  value,
  label: LABELS[value],
  title: START_UNLOCK_DETAILS[value],
  testId: `start-unlock-${value}`,
}));

function StartUnlockControl({
  value,
  onChange,
}: GameOptionControlProps<'start_unlock'>) {
  return (
    <div className={styles.control}>
      <SegmentedControl
        value={value}
        options={CHOICES}
        onChange={onChange}
        ariaLabel="Start"
        tone="neutral"
        size="sm"
        testId="start-unlock"
      />
    </div>
  );
}

function isStartUnlock(value: unknown): value is StartUnlock {
  return value === 'two_players' || value === 'full';
}

/** `GameRules.start_unlock`: when the host may start the game. Only the host ever starts it. */
export const startUnlockOption: GameOptionDef<'start_unlock'> = {
  key: 'start_unlock',
  section: 'players',
  label: 'Start',
  defaultValue: 'two_players',
  isValue: isStartUnlock,
  Control: StartUnlockControl,
  // A draw always waits for a full pool, which its own chip says.
  isMoot: drawsCountries,
  summarize: (rules: GameRules) =>
    rules.start_unlock === 'two_players' || drawsCountries(rules)
      ? null
      : {
          key: 'start_unlock',
          label: 'Starts with every seat filled',
          detail: START_UNLOCK_DETAILS.full,
        },
};
