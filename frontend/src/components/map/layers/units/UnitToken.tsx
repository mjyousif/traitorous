import { getPowerMeta } from '../../../../map/mapPackStore';
import type { IssueSeverity, Unit } from '../../../../types/diplomacy';
import {
  isChosenDisband,
  isOrderIncomplete,
} from '../../../../utils/orderHelpers';
import {
  getPieceStyleSpec,
  liftTransform,
  MapPiece,
  PieceHitArea,
  PieceLift,
  type PieceLiftState,
  pieceRim,
  pieceTransform,
  usePieceScale,
} from '../../../MapPiece';
import { UNIT_MARKERS } from './markers';
import styles from './UnitToken.module.css';
import type { UnitLayerContext } from './unitLayerContext';

/**
 * One unit on the board: its piece in the player's style, with a gold rim if it is the
 * player's own. Selecting or hovering it lifts the piece rather than ringing it. Rings
 * mark only an explicit hold, dislodgement and disbanding, and badges show supports to
 * hold and issues, with DISLODGED! or DISBAND banners.
 */
export function UnitToken({
  unit,
  ctx,
}: {
  unit: Unit;
  ctx: UnitLayerContext;
}) {
  const {
    orders,
    unitsByProv,
    controlPower,
    canControl,
    activePower,
    selectedUnit,
    interactionMode,
    hoveredUnitId,
    isUnitOrderVisible,
    issuesByUnit,
    supportCountByUnitId,
    showSimulationOverlay,
    sandboxMode,
    simulationResult,
    phase = 'Movement',
    pieceStyle,
    unitMark,
    getUnitPoint,
    describePiece,
    touchHitRadius,
    handleSelectUnitOnMap,
    onHoverUnit,
  } = ctx;
  const pieceScale = usePieceScale();

  const pt = getUnitPoint(unit);
  const meta = getPowerMeta(unit.power);
  const order = orders[unit.id];
  const isControllable = canControl(unit);
  const isTargetableWhileSelected = Boolean(
    selectedUnit && unit.id !== selectedUnit.id && interactionMode,
  );
  const isInteractive = isControllable || isTargetableWhileSelected;
  const isSelected = Boolean(selectedUnit && unit.id === selectedUnit.id);
  const isHistoryFocused = Boolean(
    controlPower === null && unit.id === hoveredUnitId,
  );
  const isHovered =
    unit.id === hoveredUnitId && (isInteractive || controlPower === null);
  // An order still being filled in raises no warning until the player moves off the unit.
  const unitIssues =
    isUnitOrderVisible(unit) && !(isSelected && isOrderIncomplete(order))
      ? issuesByUnit[unit.id] || []
      : [];
  const topSeverity: IssueSeverity | null = unitIssues.some(
    (i) => i.severity === 'error',
  )
    ? 'error'
    : unitIssues.some((i) => i.severity === 'warning')
      ? 'warning'
      : null;

  // A past turn's unit focused from the order list rises as far as a selected one.
  const lift: PieceLiftState =
    isSelected || isHistoryFocused ? 'selected' : isHovered ? 'hovered' : null;
  const canReceiveHoldSupport =
    !order ||
    order.order_type === 'HOLD' ||
    order.order_type === 'SUPPORT' ||
    order.order_type === 'CONVOY';
  const simActive = showSimulationOverlay || sandboxMode;
  const simRes =
    simActive && isUnitOrderVisible(unit)
      ? simulationResult?.resolutions[unit.id]
      : null;
  const isPastTurn = controlPower === null;
  // On the turn being played, a dislodged unit's default DISBAND is not a choice yet, so it
  // keeps its DISLODGED! banner. A past turn (no control power) shows what happened, including
  // automatic winter disbands whose stored order is still HOLD.
  const isDisbanding = Boolean(
    (order?.order_type === 'DISBAND' &&
      (isPastTurn || isChosenDisband(order))) ||
      (isPastTurn && simActive && simRes?.order_type === 'DISBAND'),
  );
  const isExplicitHold = Boolean(
    isUnitOrderVisible(unit) &&
      order &&
      order.order_type === 'HOLD' &&
      order.is_explicit,
  );
  const holdSupCount = canReceiveHoldSupport
    ? supportCountByUnitId[unit.id] || 0
    : 0;
  const isAdvancingInSim = Boolean(
    simActive &&
      isUnitOrderVisible(unit) &&
      order?.order_type === 'MOVE' &&
      simRes?.succeeded,
  );
  // On a past movement turn, the unit record isn't marked is_dislodged yet; read the resolution.
  const isDislodged = Boolean(
    unit.is_dislodged || (isPastTurn && simActive && simRes?.dislodged),
  );
  const steppedAside = Boolean(
    (unit.is_dislodged && unitsByProv[unit.province]) ||
      (isPastTurn && simActive && simRes?.dislodged),
  );
  const { frame } = describePiece(unit.province, unit.coast);
  const holdRing = isExplicitHold && !isDislodged && phase === 'Movement';
  // Each piece style marks state its own way: the themes' pieces have their own markers.
  const markers = UNIT_MARKERS[getPieceStyleSpec(pieceStyle).markers];
  const ringProps = {
    frame,
    unitType: unit.unit_type,
    unitId: unit.id,
    dislodged: isDislodged,
    disbanding: isDisbanding,
    holdRing,
  };
  const bannerY = steppedAside ? frame.steppedAsideBannerY : frame.bannerY;

  return (
    <g
      transform={pieceTransform(pt, pieceScale)}
      className={styles.mapUnitToken}
      data-selected={isSelected ? 'true' : 'false'}
      data-hovered={isHovered ? 'true' : 'false'}
      data-locked={isInteractive ? 'false' : 'true'}
      data-testid="unit-token"
      data-unit-id={unit.id}
      data-unit-power={unit.power}
      data-unit-type={unit.unit_type}
      data-province={unit.province}
      data-controllable={isControllable ? 'true' : 'false'}
      opacity={isAdvancingInSim && !isSelected ? 0.62 : 1}
      onClick={(e) => handleSelectUnitOnMap(unit, e)}
      onPointerEnter={(e) => {
        if (isInteractive && e.pointerType !== 'touch') onHoverUnit(unit.id);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'touch') onHoverUnit(null);
      }}
    >
      <PieceHitArea frame={frame} minRadius={touchHitRadius(unit.id, frame)} />

      {/* Rings that hug the piece grow with it, so a lifted piece never outgrows them */}
      {(isDislodged || isDisbanding || holdRing) && (
        <g transform={liftTransform(lift)}>
          <markers.Rings {...ringProps} />
        </g>
      )}

      <PieceLift lift={lift}>
        <g opacity={isDisbanding ? markers.disbandingOpacity : undefined}>
          <MapPiece
            style={pieceStyle}
            mark={unitMark}
            unitType={unit.unit_type}
            color={meta.color}
            rim={pieceRim({
              dislodged: isDislodged,
              disbanding: isDisbanding,
              lift,
              own: unit.power === activePower,
            })}
          />
        </g>
        {markers.Over && <markers.Over {...ringProps} />}
      </PieceLift>

      {holdSupCount > 0 && (
        <g transform={`translate(${frame.badgeLeft.x}, ${frame.badgeLeft.y})`}>
          <markers.HoldBadge count={holdSupCount} />
        </g>
      )}

      {topSeverity && (
        <g
          transform={`translate(${frame.badgeRight.x}, ${frame.badgeRight.y})`}
        >
          <markers.IssueBadge severity={topSeverity} />
        </g>
      )}

      {(unit.is_dislodged || (simActive && simRes?.dislodged)) &&
        !isDisbanding && (
          <g transform={`translate(0, ${bannerY})`}>
            <markers.Banner kind="dislodged" />
          </g>
        )}

      {isDisbanding && (
        <g transform={`translate(0, ${bannerY})`}>
          <markers.Banner kind="disband" />
        </g>
      )}
    </g>
  );
}
