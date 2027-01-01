import {
  type RadioChoice,
  RadioOptionList,
} from '../../components/settings/SettingsControls';
import { IconSelectDropdown } from '../../components/ui/IconSelectDropdown';
import type { GameRules } from '../../types/diplomacy';
import type {
  GameOptionContext,
  GameOptionControlProps,
  GameOptionDef,
} from '../types';
import styles from './OptionControl.module.css';

/** The last end year offered, in years after the map's first. Mirrors `MAX_END_YEAR_SPAN` in `backend/services/game_setup.py`. */
const MAX_SPAN = 30;
/** The end year first offered: a seven-year game, 1907 on the 1901 map. */
const DEFAULT_SPAN = 6;

type Choice = 'none' | 'year';

const CHOICES: readonly RadioChoice<Choice>[] = [
  {
    value: 'none',
    label: 'None',
    description: 'Play until someone wins or everyone agrees to a draw.',
    testId: 'end-year-none',
  },
  {
    value: 'year',
    label: 'Set a final year',
    description:
      "Ends after that year's Fall turn. Most centers wins, and a tie is a shared draw.",
    testId: 'end-year-set',
  },
];

/** Whether a game on this map can end in `year`; any year will do until the map has loaded. */
export function fitsMap(year: number, { startYear }: GameOptionContext) {
  return (
    startYear === undefined ||
    (year >= startYear && year <= startYear + MAX_SPAN)
  );
}

function EndYearControl({
  value,
  onChange,
  context,
}: GameOptionControlProps<'end_year'>) {
  const start = context.startYear;
  return (
    <RadioOptionList<Choice>
      name="game-option-end-year"
      value={value === null ? 'none' : 'year'}
      options={CHOICES}
      onChange={(choice) => {
        if (choice === 'none') onChange(null);
        else if (start !== undefined) onChange(start + DEFAULT_SPAN);
      }}
      ariaLabel="End year"
      testId="end-year"
      renderAfter={(choice) =>
        choice === 'year' &&
        start !== undefined && (
          <div className={styles.select}>
            <IconSelectDropdown
              testId="end-year-select"
              ariaLabel="Final year"
              value={String(value)}
              options={Array.from({ length: MAX_SPAN + 1 }, (_, i) => ({
                value: String(start + i),
                label: String(start + i),
              }))}
              classNames={{ trigger: styles.selectTrigger }}
              onChange={(next) => {
                if (next) onChange(Number(next));
              }}
            />
          </div>
        )
      }
    />
  );
}

function isEndYear(value: unknown): value is number | null {
  return value === null || Number.isInteger(value);
}

/** `GameRules.end_year`: the last year played, after which the most centers win. */
export const endYearOption: GameOptionDef<'end_year'> = {
  key: 'end_year',
  section: 'variants',
  label: 'End year',
  defaultValue: null,
  isValue: isEndYear,
  Control: EndYearControl,
  summarize: (rules: GameRules) =>
    rules.end_year === null
      ? null
      : {
          key: 'end_year',
          label: `Ends in ${rules.end_year}`,
          detail: `The game ends after the Fall ${rules.end_year} turn. Most centers wins, and a tie is a shared draw.`,
        },
  validate: (rules, context) =>
    rules.end_year === null || fitsMap(rules.end_year, context)
      ? null
      : `${rules.end_year} is not a year this map can end in.`,
};
