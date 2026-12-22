import {
  Anchor,
  Crosshair,
  GripHorizontal,
  MoveRight,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { getPowerMeta } from '../../../map/mapPackStore';
import type { Order, ProvinceInfo, Unit } from '../../../types/diplomacy';
import { cx } from '../../../utils/cx';
import { disbandOrder, holdOrder } from '../../../utils/orderBuilders';
import {
  getActiveOrderButton,
  isChosenDisband,
  isUnitKept,
} from '../../../utils/orderHelpers';
import { provinceName, unitTypeName } from '../../../utils/turnFormat';
import type { MapInteraction } from '../hooks/useMapInteraction';
import type { UnitMenuPlacement } from '../hooks/useUnitMenuPlacement';
import floatingStyles from './FloatingMenu.module.css';

interface UnitMenuProps {
  compact: boolean;
  placement: Pick<
    UnitMenuPlacement,
    'menuRef' | 'docked' | 'floatingStyle' | 'dragHeaderProps'
  >;
  provinces: Record<string, ProvinceInfo>;
  unit: Unit;
  /** The unit's current order, if it has one. */
  order: Order | undefined;
  isRetreatPhase: boolean;
  isAdjustmentPhase: boolean;
  /** Every disband the power owes has been picked, so the rest are kept. */
  disbandsSettled: boolean;
  interaction: Pick<
    MapInteraction,
    | 'interactionMode'
    | 'moveModeChosen'
    | 'pendingAuxOrigin'
    | 'clearSelection'
    | 'chooseMove'
    | 'chooseRetreat'
    | 'chooseSupport'
    | 'chooseConvoy'
  >;
  onUpdateOrder: (order: Order) => void;
}

/**
 * The selected unit's menu: Retreat or Disband in a retreat phase, Keep or Disband in a winter
 * adjustment, and Move, Hold, Support or Convoy otherwise, with a hint for the step the player
 * is on. It floats beside the unit, or docks at the bottom of a phone's map.
 */
export function UnitMenu({
  compact,
  placement,
  provinces,
  unit,
  order,
  isRetreatPhase,
  isAdjustmentPhase,
  disbandsSettled,
  interaction,
  onUpdateOrder,
}: UnitMenuProps) {
  const { menuRef, docked, floatingStyle, dragHeaderProps } = placement;
  const { interactionMode, pendingAuxOrigin, clearSelection } = interaction;
  const activeOrderButton = getActiveOrderButton(
    interactionMode,
    order,
    interaction.moveModeChosen,
  );
  // Pressing Retreat replaces a saved Disband's highlight until a province is picked.
  const retreating =
    order?.order_type === 'RETREAT' || interaction.moveModeChosen;
  const tap = compact ? 'Tap' : 'Click';
  const tapLower = tap.toLowerCase();
  return (
    <div
      ref={menuRef}
      className={cx(
        floatingStyles.unitFloatingMenu,
        docked && floatingStyles.dockedBar,
      )}
      data-docked={docked ? 'true' : undefined}
      data-testid={compact ? 'unit-docked-bar' : 'unit-floating-menu'}
      style={floatingStyle}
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
          <span
            className={floatingStyles.tacticalPowerDot}
            style={{
              backgroundColor: getPowerMeta(unit.power).color,
            }}
          />
          <strong>
            {unit.is_dislodged ? 'Dislodged ' : ''}
            {unitTypeName(unit.unit_type)}{' '}
            {provinceName(provinces, unit.province)}
          </strong>
        </div>
        <button
          className={floatingStyles.floatingCloseBtn}
          data-testid="floating-close-btn"
          onClick={clearSelection}
          title="Close (Esc)"
        >
          <X size={14} />
          {compact && <span>Cancel</span>}
        </button>
      </div>

      {isRetreatPhase ? (
        <>
          <div
            className={floatingStyles.floatingMenuButtons}
            style={{ gridTemplateColumns: '1fr 1fr' }}
          >
            <button
              className={floatingStyles.tacticalModeBtn}
              data-state={retreating ? 'active' : undefined}
              onClick={interaction.chooseRetreat}
            >
              <MoveRight size={13} />
              Retreat
            </button>
            <button
              className={floatingStyles.tacticalModeBtn}
              data-tone="danger"
              data-state={
                !retreating && isChosenDisband(order) ? 'active' : undefined
              }
              onClick={() => {
                onUpdateOrder(disbandOrder(unit));
                clearSelection();
              }}
            >
              <Trash2 size={13} />
              Disband
            </button>
          </div>
          <div
            className={floatingStyles.floatingMenuHint}
            data-testid="floating-menu-hint"
          >
            {retreating
              ? `${tap} a green province to Retreat`
              : `${tap} a green province on the map to Retreat, or ${tapLower} Disband`}
          </div>
        </>
      ) : isAdjustmentPhase ? (
        <>
          <div
            className={floatingStyles.floatingMenuButtons}
            style={{ gridTemplateColumns: '1fr 1fr' }}
          >
            <button
              className={floatingStyles.tacticalModeBtn}
              data-state={
                isUnitKept(order, disbandsSettled) ? 'hold' : undefined
              }
              onClick={() => {
                onUpdateOrder(holdOrder(unit));
                clearSelection();
              }}
            >
              <Shield size={13} />
              Keep Unit
            </button>
            <button
              className={floatingStyles.tacticalModeBtn}
              data-tone="danger"
              data-state={
                order?.order_type === 'DISBAND' ? 'active' : undefined
              }
              onClick={() => {
                onUpdateOrder(disbandOrder(unit));
                clearSelection();
              }}
            >
              <Trash2 size={13} />
              Disband
            </button>
          </div>
          <div
            className={floatingStyles.floatingMenuHint}
            data-testid="floating-menu-hint"
          >
            Choose whether to Keep or Disband this unit for Winter Adjustments
          </div>
        </>
      ) : (
        <>
          <div className={floatingStyles.floatingMenuButtons}>
            <button
              className={floatingStyles.tacticalModeBtn}
              data-state={activeOrderButton === 'MOVE' ? 'active' : undefined}
              onClick={interaction.chooseMove}
            >
              <MoveRight size={13} />
              Move
            </button>

            <button
              className={floatingStyles.tacticalModeBtn}
              data-state={activeOrderButton === 'HOLD' ? 'hold' : undefined}
              onClick={() => {
                onUpdateOrder(holdOrder(unit));
                clearSelection();
              }}
            >
              <Shield size={13} />
              Hold
            </button>

            <button
              className={floatingStyles.tacticalModeBtn}
              data-state={
                activeOrderButton === 'SUPPORT' ? 'active' : undefined
              }
              onClick={interaction.chooseSupport}
            >
              <Crosshair size={13} />
              Support
            </button>

            {unit.unit_type === 'F' &&
              provinces[unit.province]?.type === 'SEA' && (
                <button
                  className={floatingStyles.tacticalModeBtn}
                  data-state={
                    activeOrderButton === 'CONVOY' ? 'active' : undefined
                  }
                  onClick={interaction.chooseConvoy}
                >
                  <Anchor size={13} />
                  Convoy
                </button>
              )}
          </div>

          <div
            className={floatingStyles.floatingMenuHint}
            data-testid="floating-menu-hint"
          >
            {interactionMode === 'MOVE' &&
              (compact
                ? 'Tap a green province to Move'
                : 'Click a green province to Move • Drag header to move')}
            {interactionMode === 'SUPPORT_PICK_UNIT' &&
              `Step 1/2: ${tap} unit to Support`}
            {interactionMode === 'SUPPORT_PICK_TARGET' &&
              `Step 2/2: ${tap} destination for ${pendingAuxOrigin} (or ${tapLower} ${pendingAuxOrigin} to Hold)`}
            {interactionMode === 'CONVOY_PICK_ARMY' &&
              `Step 1/2: ${tap} coastal Army to Convoy (green = adjacent shore, blue = via fleet chain)`}
            {interactionMode === 'CONVOY_PICK_TARGET' &&
              `Step 2/2: ${tap} destination coast (green = direct / ready, blue = multi-ship chain)`}
          </div>
        </>
      )}
    </div>
  );
}
