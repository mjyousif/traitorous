import { getPowerMeta } from '../../../../map/mapPackStore';
import type { Order, Unit } from '../../../../types/diplomacy';
import {
  getPieceStyleSpec,
  MapPiece,
  PieceOutline,
  pieceTransform,
} from '../../../MapPiece';
import {
  computeArrow,
  resolveMoveTargetPoint,
} from '../../utils/curveGeometry';
import { FAILED_OPACITY, useArrowStyle } from './arrowStyle';
import type { OrderLayerContext } from './orderLayerContext';
import { GlassTube, pathStart, ThemedBadge, ThemedTag } from './themedArrows';

/**
 * A move or retreat arrow, thicker for each support it receives, coloured by its issues or simulated
 * outcome, with a +N support badge, a BOUNCED tag and a ghost piece where a simulated move lands.
 */
export function MoveArrow({
  unit,
  order,
  target,
  ctx,
}: {
  unit: Unit;
  order: Order;
  /** The order's target, checked by the layer. */
  target: string;
  ctx: OrderLayerContext;
}) {
  const {
    getUnitPoint,
    getProvincePoint,
    issuesByUnit,
    arrowScale,
    supportCountByUnitId,
    selectedUnitId,
    hoveredUnitId,
    historyView = false,
    showSimulationOverlay,
    sandboxMode,
    simulationResult,
    describePiece,
    pieceStyle,
    unitMark,
    provinces,
  } = ctx;
  const look = useArrowStyle();
  const p1 = getUnitPoint(unit);
  const p2 = resolveMoveTargetPoint(
    unit.province,
    target,
    getProvincePoint(target, order.target_coast),
    ctx.orderScale,
  );

  const unitIssues = issuesByUnit[unit.id] || [];
  const hasError = unitIssues.some((i) => i.severity === 'error');
  const hasWarn = unitIssues.some((i) => i.severity === 'warning');
  const supCount = supportCountByUnitId[unit.id] || 0;
  const isSelectedOrHovered =
    unit.id === selectedUnitId || unit.id === hoveredUnitId;
  const hasHistoryFocus = Boolean(
    historyView && (hoveredUnitId || selectedUnitId),
  );
  const isDimmed = hasHistoryFocus && !isSelectedOrHovered;

  const simActive = showSimulationOverlay || sandboxMode;
  const simRes = simActive ? simulationResult?.resolutions[unit.id] : null;
  // A past turn's outcome labels are drawn over the pieces by OrderOutcomeLabelsLayer, and a
  // failed order fades so what happened stands out.
  const showInArrowLabels = !historyView;
  const isFadedFailure = Boolean(
    historyView && simRes && !simRes.succeeded && !isSelectedOrHovered,
  );

  let strokeColor =
    order.order_type === 'RETREAT' ? '#ea580c' : look.colorFor(unit.power);
  let dashArray: string | undefined =
    order.order_type === 'RETREAT'
      ? '8 4'
      : order.via_convoy
        ? '10 5'
        : undefined;

  if (hasError) {
    strokeColor = '#dc2626';
    dashArray = '6 5';
  } else if (hasWarn) {
    strokeColor = '#d97706';
  } else if (simActive && simRes) {
    if (simRes.succeeded) {
      strokeColor = '#059669';
    } else {
      strokeColor = '#e11d48';
      dashArray = '7 5';
    }
  }

  const strokeWidth =
    (4.5 +
      supCount * 1.8 +
      (isSelectedOrHovered ? (historyView ? 2.2 : 1.2) : 0)) *
    look.widthScale;
  const arrow = computeArrow(p1, p2, strokeWidth, 0.14, arrowScale);
  const { head, mid } = arrow;
  const path = look.wobble(arrow.path, unit.id);
  // A look may drop the pale halo; the yellow one that marks a focused past-turn order stays.
  const markers = getPieceStyleSpec(pieceStyle).markers;
  const glass = markers === 'glass';
  const showHalo =
    (look.halo && !glass) || (isSelectedOrHovered && historyView);
  const haloColor = isSelectedOrHovered && historyView ? '#fde047' : '#fef3c7';
  const haloExtra = isSelectedOrHovered && historyView ? 6.5 : 3.5;
  const haloOpacity = isSelectedOrHovered && historyView ? '0.95' : '0.9';
  const meta = getPowerMeta(unit.power);
  const ghostPiece = describePiece(target, order.target_coast);

  return (
    <g
      pointerEvents="none"
      opacity={
        (isDimmed ? 0.22 : isFadedFailure ? FAILED_OPACITY : 1) * look.opacity
      }
      data-testid="order-arrow"
      data-order-unit={unit.id}
      data-order-type={order.order_type}
      data-order-target={target || ''}
    >
      {showHalo && (
        <>
          <path
            d={path}
            fill="none"
            stroke={haloColor}
            strokeWidth={strokeWidth + haloExtra}
            strokeOpacity={haloOpacity}
            strokeLinecap="round"
          />
          <polygon
            points={head}
            fill={haloColor}
            stroke={haloColor}
            strokeWidth={haloExtra}
            opacity={haloOpacity}
            strokeLinejoin="round"
          />
        </>
      )}
      {glass ? (
        <GlassTube
          path={path}
          head={head}
          start={pathStart(arrow.path)}
          color={strokeColor}
          width={strokeWidth}
          dashArray={dashArray}
        />
      ) : (
        <>
          <path
            d={path}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeDasharray={dashArray}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <polygon
            points={head}
            fill={strokeColor}
            data-testid="order-arrowhead"
          />
        </>
      )}

      {showInArrowLabels && supCount > 0 && markers !== 'standard' && (
        <g transform={`translate(${mid.x}, ${mid.y})`}>
          <ThemedBadge markers={markers} count={supCount} />
        </g>
      )}

      {showInArrowLabels && supCount > 0 && markers === 'standard' && (
        <g transform={`translate(${mid.x}, ${mid.y})`}>
          <rect
            x="-16"
            y="-11"
            width="32"
            height="22"
            rx="11"
            fill="#0f766e"
            stroke="#fef3c7"
            strokeWidth="1.8"
          />
          <text
            y="5"
            textAnchor="middle"
            fill="#ffffff"
            fontSize="12"
            fontWeight="800"
          >
            +{supCount}
          </text>
        </g>
      )}

      {showInArrowLabels &&
        simActive &&
        simRes &&
        simRes.bounced &&
        markers !== 'standard' && (
          <g transform={`translate(${mid.x}, ${mid.y - 16})`}>
            <ThemedTag markers={markers} text="Bounced" />
          </g>
        )}

      {showInArrowLabels &&
        simActive &&
        simRes &&
        simRes.bounced &&
        markers === 'standard' && (
          <g transform={`translate(${mid.x}, ${mid.y - 16})`}>
            <rect
              x="-36"
              y="-10"
              width="72"
              height="20"
              rx="5"
              fill="#be123c"
              stroke="#fff"
              strokeWidth="1.4"
            />
            <text
              y="4"
              textAnchor="middle"
              fill="#fff"
              fontSize="10"
              fontWeight="800"
            >
              ✕ BOUNCED
            </text>
          </g>
        )}

      {/* GHOST PREVIEW UNIT TOKEN AT DESTINATION WHEN MOVE SUCCEEDS */}
      {simActive && simRes && simRes.succeeded && (
        <g transform={pieceTransform(p2, ctx.pieceFit ?? 1)} opacity="0.88">
          <PieceOutline
            frame={ghostPiece.frame}
            unitType={unit.unit_type}
            radius={22}
            fill="rgba(16, 185, 129, 0.22)"
            stroke="#10b981"
            strokeWidth="2.5"
            strokeDasharray="4 3"
          />
          <MapPiece
            style={pieceStyle}
            mark={unitMark}
            unitType={unit.unit_type}
            color={meta.color}
            variant="ghost"
            rim="#34d399"
            frame={ghostPiece.frame}
            flagDirection={ghostPiece.flagDirection}
            hasStar={Boolean(provinces[target]?.is_supply_center)}
          />
        </g>
      )}
    </g>
  );
}
