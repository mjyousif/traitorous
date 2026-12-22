import { AlertTriangle, Info } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Order,
  OrderResolution,
  OrderType,
  Power,
  ProvinceInfo,
  Unit,
  UnitMoveOptions,
  ValidationIssue,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { splitProvinceCode } from '../../utils/orderHelpers';
import type { BoardUnitMark } from '../../utils/themePieces';
import { Card } from '../ui/Card';
import { UnitCardCompactRow } from './UnitCardCompactRow';
import { UnitCardDetail } from './UnitCardDetail';
import styles from './UnitMacroCard.module.css';

export interface UnitMacroCardProps {
  unit: Unit;
  order: Order | undefined;
  powerMeta: {
    name: string;
    shortName: string;
    color: string;
    textColor?: string;
  };
  provinces: Record<string, ProvinceInfo>;
  units: Unit[];
  unitsByProv: Record<string, Unit>;
  orders: Record<string, Order>;
  ownership?: Record<string, Power>;
  reachable: { province: string; coasts: string[] }[];
  validRetreats: { province: string; coasts: string[] }[];
  unitOptions?: UnitMoveOptions | null;
  summary: { verb: string; targetText: string; badgeColor: string };
  unitIssues: ValidationIssue[];
  simRes: OrderResolution | null | undefined;
  isSelected: boolean;
  isHovered: boolean;
  hasError: boolean;
  hasWarn: boolean;
  isDisbanding: boolean;
  isRetreatPhase: boolean;
  isAdjustmentPhase: boolean;
  buildCount: number;
  /** Every disband the power owes has been picked, so the rest are kept. */
  disbandsSettled?: boolean;
  compact?: boolean;
  /** True while watching a live match whose orders are masked until resolution. */
  ordersHidden?: boolean;
  unitMark?: BoardUnitMark;
  useNativeSelect?: boolean;
  /** Desktop selects the unit when an order tab is picked; the phone sheet keeps the sheet open. */
  selectOnOrderTypeChange?: boolean;
  onSelectUnit: (id: string | null) => void;
  onHoverUnit: (id: string | null) => void;
  onHighlightProvinces: (provs: string[]) => void;
  onUpdateOrder: (order: Order) => void;
  handleOrderTypeChange: (unit: Unit, type: OrderType) => void;
  /** Optional remove action rendered inside the card header (used by suggestion drafts). */
  onRemove?: () => void;
  removeLabel?: string;
}

export const UnitMacroCard: React.FC<UnitMacroCardProps> = ({
  unit,
  order,
  powerMeta,
  provinces,
  units,
  unitsByProv,
  orders,
  ownership,
  reachable,
  validRetreats,
  unitOptions = null,
  summary,
  unitIssues,
  simRes,
  isSelected,
  isHovered,
  hasError,
  hasWarn,
  isDisbanding,
  isRetreatPhase,
  isAdjustmentPhase,
  buildCount,
  disbandsSettled = true,
  compact = false,
  ordersHidden = false,
  unitMark = 'icons',
  useNativeSelect = false,
  selectOnOrderTypeChange = true,
  onSelectUnit,
  onHoverUnit,
  onHighlightProvinces,
  onUpdateOrder,
  handleOrderTypeChange: changeOrderType,
  onRemove,
  removeLabel,
}) => {
  // Picking an order type on a desktop card also picks the unit, never toggling it off.
  // On a phone sheet, order controls stay inside the open sheet instead of dropping to the docked bar.
  const handleOrderTypeChange = (u: Unit, type: OrderType) => {
    if (selectOnOrderTypeChange && !isSelected) onSelectUnit(u.id);
    changeOrderType(u, type);
  };

  const isCompactRow = compact;
  const cardRef = useRef<HTMLDivElement>(null);
  const isCardHoveredRef = useRef(false);
  const [isCardHovered, setIsCardHovered] = useState(false);

  const clearCardHover = useCallback(() => {
    isCardHoveredRef.current = false;
    setIsCardHovered(false);
    onHoverUnit(null);
    onHighlightProvinces([]);
  }, [onHoverUnit, onHighlightProvinces]);

  // Clicking an overflowing dropdown option unmounts the listbox while it is under the
  // cursor, so Chromium may skip pointerLeave on the card when the pointer next moves.
  useEffect(() => {
    if (!isCardHovered) return;
    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        clearCardHover();
      }
    };
    document.addEventListener('pointermove', handlePointerMove, {
      passive: true,
    });
    return () => {
      document.removeEventListener('pointermove', handlePointerMove);
    };
  }, [isCardHovered, clearCardHover]);
  // Diagnostic alerts (errors, warnings, and info) stay folded behind the upper-right icon
  // until the player clicks it to inspect them.
  const hasIssuesToggle = unitIssues.length > 0;
  const [isIssuesOpen, setIsIssuesOpen] = useState(false);
  const visibleIssues = isIssuesOpen ? unitIssues : [];

  const getCardHighlightedProvinces = useCallback(() => {
    const provs = [unit.province];
    if (order?.target) provs.push(order.target);
    if (order?.aux_unit_origin) provs.push(order.aux_unit_origin);
    return provs;
  }, [unit.province, order?.target, order?.aux_unit_origin]);

  const handleHoverOptionProvince = useCallback(
    (prov: string | null) => {
      if (prov) {
        onHighlightProvinces([splitProvinceCode(prov).base]);
      } else if (isCardHoveredRef.current) {
        onHighlightProvinces(getCardHighlightedProvinces());
      } else {
        onHighlightProvinces([]);
      }
    },
    [onHighlightProvinces, getCardHighlightedProvinces],
  );

  return (
    <Card
      key={unit.id}
      ref={cardRef}
      density={isCompactRow ? 'compact' : 'list'}
      className={styles.unitMacroCard}
      selected={isSelected}
      hovered={isHovered}
      accent={
        unit.is_dislodged ? 'warning' : isDisbanding ? 'danger' : undefined
      }
      data-testid="unit-macro-card"
      data-unit-id={unit.id}
      data-compact={isCompactRow ? 'true' : undefined}
      data-status={hasError ? 'error' : hasWarn ? 'warning' : undefined}
      onClick={() => onSelectUnit(isSelected ? null : unit.id)}
      onPointerEnter={(e) => {
        if (e.pointerType === 'touch') return;
        isCardHoveredRef.current = true;
        setIsCardHovered(true);
        onHoverUnit(unit.id);
        onHighlightProvinces(getCardHighlightedProvinces());
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'touch') return;
        clearCardHover();
      }}
    >
      {isCompactRow ? (
        <UnitCardCompactRow
          unit={unit}
          order={order}
          powerColor={powerMeta.color}
          unitMark={unitMark}
          provinces={provinces}
          units={units}
          unitsByProv={unitsByProv}
          orders={orders}
          ownership={ownership}
          reachable={reachable}
          validRetreats={validRetreats}
          unitOptions={unitOptions}
          isDisbanding={isDisbanding}
          isRetreatPhase={isRetreatPhase}
          isAdjustmentPhase={isAdjustmentPhase}
          buildCount={buildCount}
          disbandsSettled={disbandsSettled}
          ordersHidden={ordersHidden}
          useNativeSelect={useNativeSelect}
          hasIssuesToggle={hasIssuesToggle}
          hasError={hasError}
          hasWarn={hasWarn}
          isIssuesOpen={isIssuesOpen}
          onToggleIssues={() => setIsIssuesOpen((open) => !open)}
          handleOrderTypeChange={handleOrderTypeChange}
          onUpdateOrder={onUpdateOrder}
          onHoverProvince={handleHoverOptionProvince}
          onRemove={onRemove}
          removeLabel={removeLabel}
        />
      ) : (
        <UnitCardDetail
          unit={unit}
          order={order}
          powerColor={powerMeta.color}
          unitMark={unitMark}
          provinces={provinces}
          units={units}
          unitsByProv={unitsByProv}
          orders={orders}
          ownership={ownership}
          reachable={reachable}
          validRetreats={validRetreats}
          unitOptions={unitOptions}
          summary={summary}
          hasError={hasError}
          hasWarn={hasWarn}
          hasIssuesToggle={hasIssuesToggle}
          isIssuesOpen={isIssuesOpen}
          onToggleIssues={() => setIsIssuesOpen((open) => !open)}
          isDisbanding={isDisbanding}
          isRetreatPhase={isRetreatPhase}
          isAdjustmentPhase={isAdjustmentPhase}
          buildCount={buildCount}
          disbandsSettled={disbandsSettled}
          ordersHidden={ordersHidden}
          useNativeSelect={useNativeSelect}
          handleOrderTypeChange={handleOrderTypeChange}
          onUpdateOrder={onUpdateOrder}
          onHoverProvince={handleHoverOptionProvince}
          onRemove={onRemove}
          removeLabel={removeLabel}
        />
      )}

      {/* Diagnostic Alerts (a compact warning row shows its warnings only while opened) */}
      {visibleIssues.map((iss) => (
        <div
          key={iss.id}
          className={cx(styles.unitDiagnosticAlert, styles[iss.severity])}
          data-testid="unit-diagnostic-alert"
          data-severity={iss.severity}
        >
          {iss.severity === 'info' ? (
            <Info size={13} className={styles.diagIcon} />
          ) : (
            <AlertTriangle size={13} className={styles.diagIcon} />
          )}
          <div>
            <strong>{iss.title}:</strong> {iss.message}
          </div>
        </div>
      ))}

      {/* Simulation Result */}
      {simRes && (
        <div
          className={cx(
            styles.unitSimResultStrip,
            simRes.succeeded ? styles.simOk : styles.simFail,
          )}
          data-testid="unit-sim-result-strip"
          data-outcome={simRes.succeeded ? 'ok' : 'fail'}
        >
          <strong>
            {simRes.succeeded ? '✓ SIMULATED:' : '✕ BOUNCED / CUT:'}
          </strong>{' '}
          {simRes.reason}
        </div>
      )}
    </Card>
  );
};
