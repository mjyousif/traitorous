import { CheckboxOptionRow } from '../../components/settings/SettingsControls';
import controlStyles from '../../components/settings/SettingsControls.module.css';
import { PowerFlag } from '../../components/ui/PowerFlag';
import type { GameRules, Power } from '../../types/diplomacy';
import { formatPowerList, powerShortName } from '../../utils/powerHelpers';
import type {
  GameOptionContext,
  GameOptionControlProps,
  GameOptionDef,
} from '../types';

const SIT_OUT_DETAIL =
  'start with no units, their home centres are neutral, and nobody can take their seat.';

/** The countries picked to sit out that are on this map, so a map change never leaves stale ones. */
function leftOut(rules: GameRules, context: GameOptionContext): Power[] {
  return rules.inactive_powers.filter((p) => context.powers.includes(p));
}

function CountriesControl({
  value,
  onChange,
  context,
}: GameOptionControlProps<'inactive_powers'>) {
  const out = new Set(value);
  const toggle = (power: Power) =>
    onChange(
      out.has(power)
        ? value.filter((p) => p !== power)
        : context.powers.filter((p) => out.has(p) || p === power),
    );
  return (
    <div
      className={controlStyles.subgroup}
      role="group"
      aria-label="Countries in play"
      data-testid="countries-in-play"
    >
      {context.powers.map((power) => {
        const inPlay = !out.has(power);
        const name = powerShortName(power, context.mapId);
        return (
          <CheckboxOptionRow
            key={power}
            checked={inPlay}
            onChange={() => toggle(power)}
            label={name}
            testId={`country-in-play-${power}`}
            data={{ 'data-power': power }}
            title={
              inPlay
                ? `${name} plays. Uncheck to leave it out.`
                : `${name} sits out. Check to bring it in.`
            }
            icon={
              <PowerFlag
                power={power}
                mapId={context.mapId}
                width={16}
                height={11}
              />
            }
          />
        );
      })}
    </div>
  );
}

function isPowerList(value: unknown): value is Power[] {
  return (
    Array.isArray(value) &&
    value.every((p) => typeof p === 'string' && p.length > 0) &&
    new Set(value).size === value.length
  );
}

/** `GameRules.inactive_powers`: countries the match plays without (#551). */
export const countriesOption: GameOptionDef<'inactive_powers'> = {
  key: 'inactive_powers',
  section: 'players',
  label: 'Countries in play',
  defaultValue: [],
  isValue: isPowerList,
  Control: CountriesControl,
  summarize: (rules, context) => {
    const out = leftOut(rules, context);
    if (out.length === 0) return null;
    const playing = context.powers.length - out.length;
    return {
      key: 'inactive_powers',
      label: `${playing} countries`,
      detail: `${formatPowerList(out, context.mapId)} sit out: they ${SIT_OUT_DETAIL}`,
    };
  },
  validate: (rules, context) => {
    const out = leftOut(rules, context);
    if (context.powers.length > 0 && context.powers.length - out.length < 2) {
      return 'At least two countries must play.';
    }
    return null;
  },
};
