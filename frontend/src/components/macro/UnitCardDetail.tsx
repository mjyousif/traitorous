import { AlertTriangle, CheckCircle2, RotateCcw, Trash2 } from 'lucide-react';
import type {
  Order,
  OrderType,
  Power,
  ProvinceInfo,
  Unit,
  UnitMoveOptions,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { ORDER_COLOR } from '../../utils/orderHelpers';
import type { BoardUnitMark } from '../../utils/themePieces';
import { provinceName, unitTypeName } from '../../utils/turnFormat';
import { Button } from '../ui/Button';
import { OrderParameterControls } from './OrderParameterControls';
import { OrderTypeTabs } from './OrderTypeTabs';
import { UnitIssueToggle } from './UnitIssueToggle';
import styles from './UnitMacroCard.module.css';
import { UnitTypeIcon } from './UnitTypeIcon';

export interface UnitCardDetailProps {
  unit: Unit;
  order: Order | undefined;
  powerColor: string;
  unitMark?: BoardUnitMark;
  provinces: Record<string, ProvinceInfo>;
  units: Unit[];
  unitsByProv: Record<string, Unit>;
  orders: Record<string, Order>;
  ownership?: Record<string, Power>;
  reachable: { province: string; coasts: string[] }[];
  validRetreats: { province: string; coasts: string[] }[];
  unitOptions: UnitMoveOptions | null;
  summary: { verb: string; targetText: string; badgeColor: string };
  hasError: boolean;
  hasWarn: boolean;
  hasIssuesToggle: boolean;
  isIssuesOpen: boolean;
  onToggleIssues: () => void;
  isDisbanding: boolean;
  isRetreatPhase: boolean;
  isAdjustmentPhase: boolean;
  buildCount: number;
  disbandsSettled: boolean;
  ordersHidden?: boolean;
  useNativeSelect: boolean;
  handleOrderTypeChange: (unit: Unit, type: OrderType) => void;
  onUpdateOrder: (order: Order) => void;
  onHoverProvince: (prov: string | null) => void;
  onRemove?: () => void;
  removeLabel?: string;
}

/** A unit's full card: identity, order controls, and (when non-hold) the behavior bar. */
export function UnitCardDetail({
  unit,
  order,
  powerColor,
  unitMark = 'icons',
  provinces,
  units,
  unitsByProv,
  orders,
  ownership,
  reachable,
  validRetreats,
  unitOptions,
  summary: _summary,
  hasError,
  hasWarn,
  hasIssuesToggle,
  isIssuesOpen,
  onToggleIssues,
  isDisbanding,
  isRetreatPhase,
  isAdjustmentPhase,
  buildCount,
  disbandsSettled,
  ordersHidden = false,
  useNativeSelect,
  handleOrderTypeChange,
  onUpdateOrder,
  onHoverProvince: handleHoverOptionProvince,
  onRemove,
  removeLabel,
}: UnitCardDetailProps) {
  const badgeColor = unit.is_dislodged
    ? ORDER_COLOR.retreat
    : isDisbanding
      ? ORDER_COLOR.disband
      : powerColor;

  const statusPill = unit.is_dislodged ? (
    <span
      className={cx(styles.unitMiniPill, styles.error)}
      data-testid="unit-mini-pill"
    >
      <AlertTriangle size={11} /> Dislodged
    </span>
  ) : isDisbanding ? (
    <span
      className={cx(styles.unitMiniPill, styles.error)}
      data-testid="unit-mini-pill"
    >
      <Trash2 size={11} /> Disbanding
    </span>
  ) : (isAdjustmentPhase && disbandsSettled) ||
    (isRetreatPhase && !unit.is_dislodged) ? (
    <span
      className={cx(styles.unitMiniPill, styles.confirmed)}
      data-testid="unit-mini-pill"
    >
      <CheckCircle2 size={11} /> Retained
    </span>
  ) : null;

  return (
    <>
      {/* Unit Card Header */}
      <div className={styles.unitCardHeader} data-testid="unit-card-header">
        <div className={styles.unitIdentity}>
          <UnitTypeIcon
            unitType={unit.unit_type}
            unitMark={unitMark}
            color={badgeColor}
            size={19}
            title={`${unitTypeName(unit.unit_type)} in ${provinceName(provinces, unit.province)}`}
          />
          <div
            className={styles.unitProvTitle}
            data-testid="unit-prov-title"
            title={`${provinceName(provinces, unit.province)} (${unit.province}${unit.coast ? `/${unit.coast}` : ''})`}
          >
            {provinceName(provinces, unit.province)}
          </div>
        </div>

        {(statusPill || hasIssuesToggle || onRemove) && (
          <div className={styles.unitHeaderRight}>
            {statusPill}
            {hasIssuesToggle && (
              <UnitIssueToggle
                hasError={hasError}
                hasWarn={hasWarn}
                isOpen={isIssuesOpen}
                onToggle={onToggleIssues}
              />
            )}
            {onRemove && (
              <Button
                variant="ghost"
                className={styles.unitRemoveBtn}
                aria-label={
                  removeLabel ??
                  `Revert ${provinceName(provinces, unit.province)}`
                }
                title="Revert suggestion"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove();
                }}
              >
                <RotateCcw size={13} />
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Order Controls */}
      {!ordersHidden && (
        <div
          className={styles.unitInlineControls}
          data-testid="unit-inline-controls"
          onClick={(e) => e.stopPropagation()}
        >
          <OrderTypeTabs
            unit={unit}
            order={order}
            provinces={provinces}
            validRetreats={validRetreats}
            isDisbanding={isDisbanding}
            isRetreatPhase={isRetreatPhase}
            isAdjustmentPhase={isAdjustmentPhase}
            buildCount={buildCount}
            disbandsSettled={disbandsSettled}
            handleOrderTypeChange={handleOrderTypeChange}
          />
          {(isRetreatPhase ? unit.is_dislodged : !isAdjustmentPhase) && (
            <OrderParameterControls
              unit={unit}
              order={order}
              provinces={provinces}
              units={units}
              unitsByProv={unitsByProv}
              orders={orders}
              ownership={ownership}
              reachable={reachable}
              validRetreats={validRetreats}
              unitOptions={unitOptions}
              isRetreatPhase={isRetreatPhase}
              compact={false}
              useNativeSelect={useNativeSelect}
              onUpdateOrder={onUpdateOrder}
              onHoverProvince={handleHoverOptionProvince}
            />
          )}
        </div>
      )}
    </>
  );
}
