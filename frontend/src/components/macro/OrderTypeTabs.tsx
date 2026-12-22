import { Anchor, Crosshair, MoveRight, Shield, Trash2 } from 'lucide-react';
import type React from 'react';
import type {
  Order,
  OrderType,
  ProvinceInfo,
  Unit,
} from '../../types/diplomacy';
import { isChosenDisband, isUnitKept } from '../../utils/orderHelpers';
import { ToggleButton } from '../ui/ToggleButton';
import styles from './OrderTypeTabs.module.css';
import { useOrderButtons } from './orderButtonsContext';

interface OrderTypeTabsProps {
  unit: Unit;
  order: Order | undefined;
  provinces: Record<string, ProvinceInfo>;
  validRetreats: { province: string; coasts: string[] }[];
  isDisbanding: boolean;
  isRetreatPhase: boolean;
  isAdjustmentPhase: boolean;
  buildCount: number;
  /** Every disband the power owes has been picked, so the rest are kept. */
  disbandsSettled: boolean;
  compact?: boolean;
  handleOrderTypeChange: (unit: Unit, type: OrderType) => void;
}

const MOVEMENT_TYPES: readonly {
  type: OrderType;
  label: string;
  Icon: typeof Shield;
}[] = [
  { type: 'HOLD', label: 'Hold', Icon: Shield },
  { type: 'MOVE', label: 'Move', Icon: MoveRight },
  { type: 'SUPPORT', label: 'Support', Icon: Crosshair },
  { type: 'CONVOY', label: 'Convoy', Icon: Anchor },
];

/**
 * The row of order-type buttons on a unit card: Retreat or Disband for a dislodged unit, Keep or
 * Disband when a power must disband in winter, otherwise Hold, Move, Support and Convoy. Renders
 * nothing when the phase has no choice for this unit.
 */
export const OrderTypeTabs: React.FC<OrderTypeTabsProps> = ({
  unit,
  order,
  provinces,
  validRetreats,
  isDisbanding,
  isRetreatPhase,
  isAdjustmentPhase,
  buildCount,
  disbandsSettled,
  compact = false,
  handleOrderTypeChange,
}) => {
  // The compact buttons show letters (H, M, S, C, R, D) when the player picks them in Display Settings
  const letters = useOrderButtons() === 'letters';
  if (isRetreatPhase) {
    if (!unit.is_dislodged) return null;
    return (
      <div
        className={styles.orderTypeTabs}
        data-testid="order-type-tabs"
        data-compact={compact ? 'true' : undefined}
      >
        {validRetreats.length > 0 && (
          <ToggleButton
            data-testid="btn-order-retreat"
            data-compact={compact ? 'true' : undefined}
            active={order?.order_type === 'RETREAT'}
            tone="warning"
            aria-label="Retreat"
            title="Retreat"
            className={styles.orderTabBtn}
            onClick={() => handleOrderTypeChange(unit, 'RETREAT')}
          >
            {compact ? (
              letters ? (
                'R'
              ) : (
                <MoveRight size={12} aria-hidden="true" />
              )
            ) : (
              <>
                <MoveRight size={11} /> Retreat
              </>
            )}
          </ToggleButton>
        )}
        <ToggleButton
          data-testid="btn-order-disband"
          data-compact={compact ? 'true' : undefined}
          active={isChosenDisband(order)}
          tone="danger"
          aria-label="Disband"
          title="Disband"
          className={styles.orderTabBtn}
          onClick={() => handleOrderTypeChange(unit, 'DISBAND')}
        >
          {compact ? (
            letters ? (
              'D'
            ) : (
              <Trash2 size={12} aria-hidden="true" />
            )
          ) : (
            <>
              <Trash2 size={11} /> Disband
            </>
          )}
        </ToggleButton>
      </div>
    );
  }

  if (isAdjustmentPhase) {
    if (!(buildCount < 0)) return null;
    return (
      <div
        className={styles.orderTypeTabs}
        data-testid="order-type-tabs"
        data-compact={compact ? 'true' : undefined}
      >
        <ToggleButton
          data-testid="btn-adjustment-keep"
          data-compact={compact ? 'true' : undefined}
          data-compact-label={compact ? 'true' : undefined}
          active={isUnitKept(order, disbandsSettled) && !isDisbanding}
          title="Keep unit"
          className={styles.orderTabBtn}
          onClick={() => handleOrderTypeChange(unit, 'HOLD')}
        >
          {compact ? (
            'Keep'
          ) : (
            <>
              <Shield size={11} /> Keep Unit
            </>
          )}
        </ToggleButton>
        <ToggleButton
          data-testid="btn-adjustment-disband"
          data-compact={compact ? 'true' : undefined}
          data-compact-label={compact ? 'true' : undefined}
          active={isDisbanding}
          tone="danger"
          title="Disband unit"
          className={styles.orderTabBtn}
          onClick={() => handleOrderTypeChange(unit, 'DISBAND')}
        >
          {compact ? (
            'Disband'
          ) : (
            <>
              <Trash2 size={11} /> Disband Unit
            </>
          )}
        </ToggleButton>
      </div>
    );
  }

  return (
    <div
      className={styles.orderTypeTabs}
      data-testid="order-type-tabs"
      data-compact={compact ? 'true' : undefined}
    >
      {MOVEMENT_TYPES.map(({ type: oType, label, Icon }) => {
        const convoyUnsupported =
          oType === 'CONVOY' &&
          (unit.unit_type !== 'F' || provinces[unit.province]?.type !== 'SEA');
        if (convoyUnsupported && !compact) {
          return null;
        }
        const active = (order?.order_type || 'HOLD') === oType;
        return (
          <ToggleButton
            key={oType}
            disabled={convoyUnsupported}
            className={styles.orderTabBtn}
            data-testid={`btn-order-type-${oType}`}
            data-compact={compact ? 'true' : undefined}
            active={active}
            aria-label={label}
            title={convoyUnsupported ? 'Only fleets at sea can convoy' : label}
            onClick={() => handleOrderTypeChange(unit, oType)}
          >
            {compact ? (
              letters ? (
                oType[0]
              ) : (
                <Icon size={12} aria-hidden="true" />
              )
            ) : (
              <>
                <Icon size={11} aria-hidden="true" />
                {label}
              </>
            )}
          </ToggleButton>
        );
      })}
    </div>
  );
};
