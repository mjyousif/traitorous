import { Anchor, Crosshair, MoveRight, Shield, Trash2 } from 'lucide-react';
import type React from 'react';
import type {
  Order,
  OrderType,
  ProvinceInfo,
  Unit,
} from '../../types/diplomacy';
import { isChosenDisband } from '../../utils/orderHelpers';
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
          <button
            type="button"
            data-testid="btn-order-retreat"
            data-compact={compact ? 'true' : undefined}
            aria-pressed={order?.order_type === 'RETREAT'}
            aria-label="Retreat"
            data-active={order?.order_type === 'RETREAT' ? 'true' : undefined}
            title="Retreat"
            className={styles.orderTabBtn}
            style={
              order?.order_type === 'RETREAT'
                ? {
                    backgroundColor: '#ea580c',
                    borderColor: '#fdba74',
                    color: '#fff',
                  }
                : undefined
            }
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
          </button>
        )}
        <button
          type="button"
          data-testid="btn-order-disband"
          data-compact={compact ? 'true' : undefined}
          aria-pressed={isChosenDisband(order)}
          aria-label="Disband"
          data-active={isChosenDisband(order) ? 'true' : undefined}
          title="Disband"
          className={styles.orderTabBtn}
          style={
            isChosenDisband(order)
              ? {
                  backgroundColor: '#dc2626',
                  borderColor: '#fca5a5',
                  color: '#fff',
                }
              : undefined
          }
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
        </button>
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
        <button
          type="button"
          data-testid="btn-adjustment-keep"
          data-compact={compact ? 'true' : undefined}
          data-compact-label={compact ? 'true' : undefined}
          aria-pressed={!isDisbanding}
          data-active={!isDisbanding ? 'true' : undefined}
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
        </button>
        <button
          type="button"
          data-testid="btn-adjustment-disband"
          data-compact={compact ? 'true' : undefined}
          data-compact-label={compact ? 'true' : undefined}
          aria-pressed={isDisbanding}
          data-active={isDisbanding ? 'true' : undefined}
          title="Disband unit"
          className={styles.orderTabBtn}
          style={
            isDisbanding
              ? {
                  backgroundColor: '#dc2626',
                  borderColor: '#fca5a5',
                  color: '#fff',
                }
              : undefined
          }
          onClick={() => handleOrderTypeChange(unit, 'DISBAND')}
        >
          {compact ? (
            'Disband'
          ) : (
            <>
              <Trash2 size={11} /> Disband Unit
            </>
          )}
        </button>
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
          <button
            key={oType}
            type="button"
            disabled={convoyUnsupported}
            className={styles.orderTabBtn}
            data-testid={`btn-order-type-${oType}`}
            data-compact={compact ? 'true' : undefined}
            data-active={active ? 'true' : undefined}
            aria-pressed={active}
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
          </button>
        );
      })}
    </div>
  );
};
