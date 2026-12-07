import {
  Anchor,
  Ban,
  Crosshair,
  MoveRight,
  PlusCircle,
  Shield,
  Trash2,
} from 'lucide-react';
import type React from 'react';
import { usePowersInPlay } from '../../hooks/usePowersInPlay';
import { getPowerMeta } from '../../map/mapPackStore';
import type { Power } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import {
  ALL_HISTORY_ACTIONS,
  type HistoryActionType,
  toggleHistoryAction,
  toggleHistoryPower,
} from '../../utils/historyHelpers';
import { accessiblePowerColor, powerCode } from '../../utils/powerHelpers';
import { PowerFlag } from '../ui/PowerFlag';
import styles from './TurnHistorySelector.module.css';

export { powerCode };

export interface PowerFilterChipsProps {
  /** Selected nation filters. Empty means every nation is shown. */
  powers: readonly Power[];
  /** Powers to render as chips. Defaults to all powers in the active map. */
  availablePowers?: readonly Power[];
  disabled: boolean;
  onSelectPowers: (powers: Power[]) => void;
  /** Whether to include the leading "All" reset chip. */
  showAllChip?: boolean;
  className?: string;
  chipClassName?: string;
}

/** Nation filter chips for narrowing a past turn's orders on the map and sidebar. */
export const PowerFilterChips: React.FC<PowerFilterChipsProps> = ({
  powers,
  availablePowers,
  disabled,
  onSelectPowers,
  showAllChip = true,
  className,
  chipClassName,
}) => {
  const inPlay = usePowersInPlay();
  const powerList = availablePowers ?? inPlay;
  return (
    <fieldset
      className={cx(styles.turnHistoryPowers, className)}
      aria-label="Nations shown"
      data-has-selection={powers.length > 0 ? 'true' : undefined}
      disabled={disabled}
      title={disabled ? 'Filter by nation' : undefined}
    >
      {showAllChip && (
        <button
          type="button"
          className={cx(styles.turnHistoryChip, chipClassName)}
          data-testid="turn-history-power"
          data-power="ALL"
          data-active={powers.length === 0 ? 'true' : undefined}
          aria-pressed={powers.length === 0}
          onClick={() => onSelectPowers([])}
        >
          All
        </button>
      )}
      {powerList.map((p) => {
        const selected = powers.includes(p);
        const powerName = getPowerMeta(p).name;
        const label = selected
          ? `Remove ${powerName} from filter`
          : `Include ${powerName} in filter`;
        return (
          <button
            key={p}
            type="button"
            className={cx(
              styles.turnHistoryChip,
              styles.turnHistoryFlagChip,
              chipClassName,
            )}
            data-testid="turn-history-power"
            data-power={p}
            data-active={selected ? 'true' : undefined}
            aria-pressed={selected}
            aria-label={label}
            title={label}
            style={
              {
                '--chip-color': accessiblePowerColor(p),
              } as React.CSSProperties
            }
            onClick={() =>
              onSelectPowers(toggleHistoryPower(powers, p, powerList))
            }
          >
            <PowerFlag power={p} width={18} height={12} aria-hidden="true" />
          </button>
        );
      })}
    </fieldset>
  );
};

const ACTION_META: Record<
  HistoryActionType,
  { label: string; Icon: React.FC<{ size?: number }> }
> = {
  HOLD: { label: 'Hold', Icon: Shield },
  SUPPORT: { label: 'Support', Icon: Crosshair },
  CONVOY: { label: 'Convoy', Icon: Anchor },
  MOVE: { label: 'Move', Icon: MoveRight },
  BUILD: { label: 'Build', Icon: PlusCircle },
  DISBAND: { label: 'Disband', Icon: Trash2 },
  WAIVE: { label: 'Waive', Icon: Ban },
};

export interface ActionFilterChipsProps {
  /** Selected actions. Empty means every action type for the phase is shown. */
  actions: readonly HistoryActionType[];
  /** Action types available in the current phase (defaults to Movement actions). */
  availableActions?: readonly HistoryActionType[];
  onSelectActions: (actions: HistoryActionType[]) => void;
  className?: string;
  chipClassName?: string;
}

/** Phase-aware action filter chips for narrowing a past Movement or Adjustments turn on the map and sidebar. */
export const ActionFilterChips: React.FC<ActionFilterChipsProps> = ({
  actions,
  availableActions = ALL_HISTORY_ACTIONS,
  onSelectActions,
  className,
  chipClassName,
}) => (
  <fieldset
    className={cx(styles.turnHistoryPowers, className)}
    aria-label="Turn actions shown"
  >
    {availableActions.map((action) => {
      const selected = actions.includes(action);
      const { label, Icon } = ACTION_META[action];
      return (
        <button
          key={action}
          type="button"
          className={cx(
            styles.turnHistoryChip,
            styles.turnHistoryActionChip,
            chipClassName,
          )}
          data-testid="turn-history-action"
          data-action={action}
          data-active={selected ? 'true' : undefined}
          aria-pressed={selected}
          onClick={() =>
            onSelectActions(
              toggleHistoryAction(actions, action, availableActions),
            )
          }
        >
          <Icon size={11} />
          <span>{label}</span>
        </button>
      );
    })}
  </fieldset>
);
