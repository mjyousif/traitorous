import { Anchor, GripHorizontal, PlusCircle, Swords, X } from 'lucide-react';
import type { Order, Power, ProvinceInfo } from '../../../types/diplomacy';
import { cx } from '../../../utils/cx';
import { buildOrder, waiveOrder } from '../../../utils/orderBuilders';
import { isChosenWaive } from '../../../utils/orderHelpers';
import { provinceName } from '../../../utils/turnFormat';
import type { UnitMenuPlacement } from '../hooks/useUnitMenuPlacement';
import floatingStyles from './FloatingMenu.module.css';

const COAST_NAMES: Record<string, string> = {
  NC: 'North Coast',
  SC: 'South Coast',
  EC: 'East Coast',
  WC: 'West Coast',
};

function coastFullName(code: string): string {
  return COAST_NAMES[code] ?? code;
}

interface BuildMenuProps {
  compact: boolean;
  placement: Pick<
    UnitMenuPlacement,
    'menuRef' | 'docked' | 'floatingStyle' | 'dragHeaderProps'
  >;
  provinces: Record<string, ProvinceInfo>;
  /** The build slot's id, `BUILD_<POWER>_<HOME>`. */
  slotId: string;
  home: string;
  /** What the slot holds now, if anything. */
  order: Order | null | undefined;
  /** The power that would build here. */
  power: Power;
  onUpdateOrder: (order: Order) => void;
  onClose: () => void;
}

/** The winter build menu for one home centre: an army, a fleet (per coast), or waive. */
export function BuildMenu({
  compact,
  placement,
  provinces,
  slotId,
  home,
  order,
  power,
  onUpdateOrder,
  onClose,
}: BuildMenuProps) {
  const { menuRef, docked, floatingStyle, dragHeaderProps } = placement;
  const prov = provinces[home];
  const coasts = prov?.type === 'COAST' ? (prov.coasts ?? []) : [];
  const isCoastal = prov?.type === 'COAST';
  const buttonCount =
    2 + (isCoastal ? (coasts.length > 0 ? coasts.length : 1) : 0);
  const useTwoCols = buttonCount === 2 || buttonCount === 4;
  const homeName = provinceName(provinces, home);
  const coastLegend =
    coasts.length > 0
      ? ` (${coasts.map((c) => `${c} = ${coastFullName(c)}`).join(', ')})`
      : '';
  return (
    <div
      ref={menuRef}
      className={cx(
        floatingStyles.unitFloatingMenu,
        docked && floatingStyles.dockedBar,
      )}
      data-docked={docked ? 'true' : undefined}
      data-testid={compact ? 'unit-docked-bar' : 'unit-floating-menu'}
      style={{
        ...floatingStyle,
        borderColor: '#22c55e',
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className={floatingStyles.floatingMenuHeader}
        data-testid="floating-menu-header"
        {...dragHeaderProps}
      >
        <div className={floatingStyles.floatingUnitTitle}>
          <GripHorizontal
            size={13}
            className={floatingStyles.floatingDragGrip}
          />
          <PlusCircle size={13} style={{ color: '#4ade80' }} />
          <strong>Build in {provinceName(provinces, home)}</strong>
        </div>
        <button
          className={floatingStyles.floatingCloseBtn}
          data-testid="floating-close-btn"
          onClick={onClose}
          title="Close (Esc)"
        >
          <X size={14} />
          {compact && <span>Cancel</span>}
        </button>
      </div>

      <div
        className={floatingStyles.floatingMenuButtons}
        data-cols={useTwoCols ? '2' : undefined}
      >
        <button
          className={floatingStyles.tacticalModeBtn}
          data-state={
            order?.order_type === 'BUILD' && order?.unit_type === 'A'
              ? 'hold'
              : undefined
          }
          onClick={() => {
            onUpdateOrder(buildOrder(slotId, power, home, 'A', null));
            onClose();
          }}
        >
          <Swords size={13} />+ Army
        </button>

        {isCoastal &&
          (coasts.length > 0 ? (
            coasts.map((cst) => (
              <button
                key={cst}
                className={floatingStyles.tacticalModeBtn}
                title={`Build Fleet on ${coastFullName(cst)} (${cst})`}
                data-state={
                  order?.order_type === 'BUILD' &&
                  order?.unit_type === 'F' &&
                  order?.origin_coast === cst
                    ? 'hold'
                    : undefined
                }
                onClick={() => {
                  onUpdateOrder(buildOrder(slotId, power, home, 'F', cst));
                  onClose();
                }}
              >
                <Anchor size={13} />+ F ({cst})
              </button>
            ))
          ) : (
            <button
              className={floatingStyles.tacticalModeBtn}
              data-state={
                order?.order_type === 'BUILD' && order?.unit_type === 'F'
                  ? 'hold'
                  : undefined
              }
              onClick={() => {
                onUpdateOrder(buildOrder(slotId, power, home, 'F', null));
                onClose();
              }}
            >
              <Anchor size={13} />+ Fleet
            </button>
          ))}

        <button
          className={floatingStyles.tacticalModeBtn}
          title="Leave this home center empty this winter"
          data-state={isChosenWaive(order ?? undefined) ? 'muted' : undefined}
          onClick={() => {
            onUpdateOrder(waiveOrder(slotId, power, home));
            onClose();
          }}
        >
          <X size={13} />
          Waive
        </button>
      </div>
      <div
        className={floatingStyles.floatingMenuHint}
        data-testid="floating-menu-hint"
      >
        Choose unit type to build in {homeName} or Waive{coastLegend}
      </div>
    </div>
  );
}
