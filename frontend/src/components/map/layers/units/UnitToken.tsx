import { getPowerMeta } from '../../../../map/mapPackStore';
import type { IssueSeverity, Unit } from '../../../../types/diplomacy';
import {
  isChosenDisband,
  isOrderIncomplete,
} from '../../../../utils/orderHelpers';
import {
  liftTransform,
  MapPiece,
  PieceHitArea,
  PieceHoldOutline,
  PieceLift,
  type PieceLiftState,
  PieceOutline,
  pieceCarriesStar,
  pieceRim,
} from '../../../MapPiece';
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
    provinces,
    ownership,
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
    pieceStyle,
    unitMark,
    getUnitPoint,
    describePiece,
    touchHitRadius,
    handleSelectUnitOnMap,
    onHoverUnit,
  } = ctx;
  const hasOwnershipData = Object.keys(ownership).length > 0;
  const getStarOwnerColor = (province: string): string | undefined => {
    const pInfo = provinces[province];
    const owner =
      ownership[province] ||
      (pInfo?.is_supply_center && hasOwnershipData
        ? undefined
        : pInfo?.home_power);
    return owner ? getPowerMeta(owner).color : undefined;
  };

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
  const isHold = !order || order.order_type === 'HOLD';
  // On the turn being played, a dislodged unit's default DISBAND is not a choice yet, so it
  // keeps its DISLODGED! banner. A past turn (no control power) shows what happened.
  const isDisbanding =
    order?.order_type === 'DISBAND' &&
    (controlPower === null || isChosenDisband(order));
  const isExplicitHold = Boolean(
    isUnitOrderVisible(unit) &&
      order &&
      order.order_type === 'HOLD' &&
      order.is_explicit,
  );
  const holdSupCount = isHold ? supportCountByUnitId[unit.id] || 0 : 0;

  const simActive = showSimulationOverlay || sandboxMode;
  const simRes =
    simActive && isUnitOrderVisible(unit)
      ? simulationResult?.resolutions[unit.id]
      : null;
  const isAdvancingInSim = Boolean(
    simActive &&
      isUnitOrderVisible(unit) &&
      order?.order_type === 'MOVE' &&
      simRes?.succeeded,
  );

  const steppedAside = Boolean(unit.is_dislodged && unitsByProv[unit.province]);
  // A dislodged unit stepped aside, so the star stays with the unit holding the province
  const carriesStar =
    pieceCarriesStar(
      pieceStyle,
      Boolean(provinces[unit.province]?.is_supply_center),
    ) && !steppedAside;
  const { frame, flagDirection } = describePiece(
    unit.province,
    unit.coast,
    carriesStar,
  );
  const holdRing = isExplicitHold && !unit.is_dislodged;
  const bannerY = steppedAside ? frame.steppedAsideBannerY : frame.bannerY;

  return (
    <g
      transform={`translate(${pt.x}, ${pt.y})`}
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
      {(unit.is_dislodged || isDisbanding || holdRing) && (
        <g transform={liftTransform(lift)}>
          {unit.is_dislodged && (
            <g data-testid="dislodged-unit-indicator" data-unit-id={unit.id}>
              <PieceOutline
                frame={frame}
                unitType={unit.unit_type}
                radius={24}
                fill="rgba(234, 88, 12, 0.28)"
                stroke="#ea580c"
                strokeWidth="3"
                strokeDasharray="5 3"
              />
            </g>
          )}

          {isDisbanding && (
            <PieceOutline
              frame={frame}
              unitType={unit.unit_type}
              radius={24}
              fill="rgba(220, 38, 38, 0.28)"
              stroke="#dc2626"
              strokeWidth="3"
              strokeDasharray="4 3"
            />
          )}

          {/* Only a hold the player chose is ringed; an unordered unit shows nothing */}
          {holdRing && (
            <PieceHoldOutline
              frame={frame}
              unitType={unit.unit_type}
              fill="none"
              stroke="#eab308"
              strokeWidth="2.8"
              opacity={0.95}
            />
          )}
        </g>
      )}

      <PieceLift lift={lift}>
        <MapPiece
          style={pieceStyle}
          mark={unitMark}
          unitType={unit.unit_type}
          color={meta.color}
          rim={pieceRim({
            dislodged: Boolean(unit.is_dislodged),
            disbanding: isDisbanding,
            lift,
            own: unit.power === activePower,
          })}
          frame={frame}
          flagDirection={flagDirection}
          hasStar={Boolean(provinces[unit.province]?.is_supply_center)}
          showStar={carriesStar}
          starOwnerColor={getStarOwnerColor(unit.province)}
        />
      </PieceLift>

      {holdSupCount > 0 && (
        <g transform={`translate(${frame.badgeLeft.x}, ${frame.badgeLeft.y})`}>
          <circle r="9" fill="#0f766e" stroke="#fef3c7" strokeWidth="1.5" />
          <text
            y="3.5"
            textAnchor="middle"
            fill="#fff"
            fontSize="10"
            fontWeight="800"
          >
            +{holdSupCount}
          </text>
        </g>
      )}

      {topSeverity && (
        <g
          transform={`translate(${frame.badgeRight.x}, ${frame.badgeRight.y})`}
        >
          <circle
            r="10.5"
            fill={topSeverity === 'error' ? '#dc2626' : '#f59e0b'}
            stroke="#1e293b"
            strokeWidth="1.8"
          />
          <text
            y="4"
            textAnchor="middle"
            fill="#1e293b"
            fontSize="13"
            fontWeight="900"
          >
            !
          </text>
        </g>
      )}

      {(unit.is_dislodged || (simActive && simRes?.dislodged)) &&
        !isDisbanding && (
          <g transform={`translate(0, ${bannerY})`}>
            <rect
              x="-38"
              y="-8"
              width="76"
              height="16"
              rx="4"
              fill="#ea580c"
              stroke="#fff"
              strokeWidth="1.2"
            />
            <text
              y="3.5"
              textAnchor="middle"
              fill="#fff"
              fontSize="8.5"
              fontWeight="800"
            >
              DISLODGED!
            </text>
          </g>
        )}

      {isDisbanding && (
        <g transform={`translate(0, ${bannerY})`}>
          <rect
            x="-36"
            y="-8"
            width="72"
            height="16"
            rx="4"
            fill="#dc2626"
            stroke="#fff"
            strokeWidth="1.2"
          />
          <text
            y="3.5"
            textAnchor="middle"
            fill="#fff"
            fontSize="8.5"
            fontWeight="800"
          >
            ✕ DISBAND
          </text>
        </g>
      )}
    </g>
  );
}
