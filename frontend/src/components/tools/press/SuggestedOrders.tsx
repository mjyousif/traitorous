import { X } from 'lucide-react';
import type React from 'react';
import { getAllPowers } from '../../../map/mapPackStore';
import type {
  Order,
  Power,
  ProvinceInfo,
  Unit,
} from '../../../types/diplomacy';
import {
  formatOrderSummary,
  isOrderIncomplete,
} from '../../../utils/orderHelpers';
import { powerShortName } from '../../../utils/powerHelpers';
import { PowerFlag } from '../../ui/PowerFlag';
import styles from './PressSuggestion.module.css';

export interface SuggestedOrdersProps {
  orders: Order[];
  viewer: Power | null;
  provinces: Record<string, ProvinceInfo>;
  unitsByProvince: Record<string, Unit>;
  /** A draft's orders can be taken off one at a time. */
  onRemove?: (unitId: string) => void;
}

/** The orders of a move suggestion in words, grouped by the power whose units they are for. */
export const SuggestedOrders: React.FC<SuggestedOrdersProps> = ({
  orders,
  viewer,
  provinces,
  unitsByProvince,
  onRemove,
}) => (
  <div className={styles.orderGroups} data-testid="suggested-orders">
    {getAllPowers()
      .filter((power) => orders.some((o) => o.power === power))
      .map((power) => (
        <div
          key={power}
          className={styles.orderGroup}
          data-testid={`suggested-orders-${power}`}
        >
          <div className={styles.orderGroupName}>
            <PowerFlag
              power={power}
              width={15}
              height={10}
              aria-hidden="true"
            />
            {power === viewer ? 'Your units' : powerShortName(power)}
          </div>
          <ul className={styles.orderLines}>
            {orders
              .filter((o) => o.power === power)
              .map((order) => {
                const summary = formatOrderSummary(
                  order,
                  provinces,
                  unitsByProvince,
                );
                return (
                  <li
                    key={order.unit_id}
                    className={styles.orderLine}
                    data-testid="suggested-order"
                    data-incomplete={
                      isOrderIncomplete(order) ? 'true' : undefined
                    }
                    title={summary.targetText}
                  >
                    <span>{summary.fullSymbolic}</span>
                    {onRemove && (
                      <button
                        type="button"
                        className={styles.removeBtn}
                        aria-label={`Remove ${summary.fullSymbolic}`}
                        onClick={() => onRemove(order.unit_id)}
                      >
                        <X size={11} />
                      </button>
                    )}
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
  </div>
);
