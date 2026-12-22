import { CheckCircle2, RotateCcw } from 'lucide-react';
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

export interface UnitCardCompactRowProps {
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
  isDisbanding: boolean;
  isRetreatPhase: boolean;
  isAdjustmentPhase: boolean;
  buildCount: number;
  disbandsSettled: boolean;
  ordersHidden?: boolean;
  useNativeSelect: boolean;
  /** Clickable icon that expands/collapses diagnostic alerts. */
  hasIssuesToggle: boolean;
  hasError: boolean;
  hasWarn: boolean;
  isIssuesOpen: boolean;
  onToggleIssues: () => void;
  handleOrderTypeChange: (unit: Unit, type: OrderType) => void;
  onUpdateOrder: (order: Order) => void;
  onHoverProvince: (prov: string | null) => void;
  onRemove?: () => void;
  removeLabel?: string;
}

/** A unit's one-line row: type icon, province, right-aligned order tabs, and subcontrols below when needed. */
export function UnitCardCompactRow({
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
  isDisbanding,
  isRetreatPhase,
  isAdjustmentPhase,
  buildCount,
  disbandsSettled,
  ordersHidden = false,
  useNativeSelect,
  hasIssuesToggle,
  hasError,
  hasWarn,
  isIssuesOpen,
  onToggleIssues,
  handleOrderTypeChange,
  onUpdateOrder,
  onHoverProvince: handleHoverOptionProvince,
  onRemove,
  removeLabel,
}: UnitCardCompactRowProps) {
  const badgeColor = unit.is_dislodged
    ? ORDER_COLOR.retreat
    : isDisbanding
      ? ORDER_COLOR.disband
      : powerColor;

  const hasSubcontrols =
    (!isAdjustmentPhase &&
      !isRetreatPhase &&
      (order?.order_type === 'MOVE' ||
        order?.order_type === 'SUPPORT' ||
        order?.order_type === 'CONVOY')) ||
    (isRetreatPhase && unit.is_dislodged && order?.order_type === 'RETREAT');

  return (
    <>
      <div className={styles.unitCompactRow} data-testid="unit-compact-row">
        <UnitTypeIcon
          unitType={unit.unit_type}
          unitMark={unitMark}
          color={badgeColor}
          size={18}
          title={`${unitTypeName(unit.unit_type)} in ${provinceName(provinces, unit.province)}`}
        />
        <span
          className={styles.unitCompactProv}
          title={`${provinceName(provinces, unit.province)} (${unit.province}${unit.coast ? `/${unit.coast}` : ''})`}
        >
          {provinceName(provinces, unit.province)}
        </span>
        <div
          className={styles.unitCompactControls}
          onClick={(e) => e.stopPropagation()}
        >
          {ordersHidden ? null : isAdjustmentPhase ? (
            buildCount < 0 ? (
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
                compact={true}
                handleOrderTypeChange={handleOrderTypeChange}
              />
            ) : (
              <span
                className={cx(styles.unitMiniPill, styles.confirmed)}
                data-testid="unit-mini-pill"
              >
                <CheckCircle2 size={10} /> Retained
              </span>
            )
          ) : isRetreatPhase ? (
            unit.is_dislodged ? (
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
                compact={true}
                handleOrderTypeChange={handleOrderTypeChange}
              />
            ) : (
              <span
                className={cx(styles.unitMiniPill, styles.confirmed)}
                data-testid="unit-mini-pill"
              >
                <CheckCircle2 size={10} /> Retained
              </span>
            )
          ) : (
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
              compact={true}
              handleOrderTypeChange={handleOrderTypeChange}
            />
          )}
        </div>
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
              removeLabel ?? `Revert ${provinceName(provinces, unit.province)}`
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
      {hasSubcontrols && (
        <div
          className={styles.unitCompactSubcontrols}
          onClick={(e) => e.stopPropagation()}
        >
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
            compact={true}
            useNativeSelect={useNativeSelect}
            onUpdateOrder={onUpdateOrder}
            onHoverProvince={handleHoverOptionProvince}
          />
        </div>
      )}
    </>
  );
}
