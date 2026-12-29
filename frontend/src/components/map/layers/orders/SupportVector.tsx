import type { Unit } from '../../../../types/diplomacy';
import { getPieceStyleSpec } from '../../../MapPiece';
import { computeArrow } from '../../utils/curveGeometry';
import { FAILED_OPACITY, useArrowStyle } from './arrowStyle';
import type { OrderLayerContext } from './orderLayerContext';
import { PieceRingAt } from './PieceRingAt';
import {
  BubbleChain,
  edgeEnd,
  edgeStart,
  GlassTube,
  pathStart,
  ThemedBadge,
  ThemedTag,
  themedRingPaint,
} from './themedArrows';

/** A support line to the supported unit, or to the middle of the move it supports, with CUT when a simulation cuts it. */
export function SupportVector({
  unit,
  target,
  auxOrigin,
  supportedUnit,
  hasVisibleMove = false,
  drawProjectedMove = false,
  projectedSupportCount = 1,
  ctx,
}: {
  unit: Unit;
  /** The order's target, checked by the layer. */
  target: string;
  /** The unit the order is for, checked by the layer. */
  auxOrigin: string;
  /** The unit standing at auxOrigin, if any. */
  supportedUnit?: Unit;
  /** True when the supported unit already has a visible MOVE arrow to target. */
  hasVisibleMove?: boolean;
  /** True when this SupportVector should render the projected auxOrigin -> target arrow and +N badge. */
  drawProjectedMove?: boolean;
  /** Number of visible supports targeting this projected (auxOrigin -> target) move. */
  projectedSupportCount?: number;
  ctx: OrderLayerContext;
}) {
  const {
    getUnitPoint,
    getProvincePoint,
    issuesByUnit,
    arrowScale,
    moveMidpointsByOrigin,
    selectedUnitId,
    hoveredUnitId,
    historyView = false,
    showSimulationOverlay,
    sandboxMode,
    simulationResult,
    pieceStyle,
  } = ctx;
  const markers = getPieceStyleSpec(pieceStyle).markers;
  const glass = markers === 'glass';
  const look = useArrowStyle();
  const isFocused = unit.id === selectedUnitId || unit.id === hoveredUnitId;
  const hasHistoryFocus = Boolean(
    historyView && (hoveredUnitId || selectedUnitId),
  );
  const isDimmed = hasHistoryFocus && !isFocused;
  const supporterPt = getUnitPoint(unit);
  const isSupportHold = auxOrigin === target;
  const matchingMoveMid =
    !isSupportHold && hasVisibleMove ? moveMidpointsByOrigin[auxOrigin] : null;
  const projectedWidth = (isFocused && historyView ? 5 : 3.5) * look.widthScale;
  const projectedHalo = isFocused && historyView ? '#fde047' : '#fef3c7';
  const projectedHaloExtra = isFocused && historyView ? 4 : 3;
  const projectedMove =
    !isSupportHold && !matchingMoveMid
      ? computeArrow(
          supportedUnit
            ? getUnitPoint(supportedUnit)
            : getProvincePoint(auxOrigin),
          getProvincePoint(target),
          projectedWidth,
          0.14,
          arrowScale,
        )
      : null;
  const projectedPath = projectedMove
    ? look.wobble(projectedMove.path, `${unit.id}:projected`)
    : '';
  const targetPoint = isSupportHold
    ? supportedUnit
      ? getUnitPoint(supportedUnit)
      : getProvincePoint(target)
    : (matchingMoveMid ?? projectedMove?.mid ?? getProvincePoint(target));

  const unitIssues = issuesByUnit[unit.id] || [];
  const hasError = unitIssues.some((i) => i.severity === 'error');
  const hasWarn = unitIssues.some((i) => i.severity === 'warning');
  const simActive = showSimulationOverlay || sandboxMode;
  const simRes = simActive ? simulationResult?.resolutions[unit.id] : null;
  // On a past turn CUT is drawn over the pieces by OrderOutcomeLabelsLayer.
  const showCutTag = simActive && Boolean(simRes?.cut) && !historyView;
  const isVoidFailure = Boolean(
    simActive &&
      simRes &&
      !simRes.succeeded &&
      !simRes.cut &&
      !simRes.dislodged,
  );
  const isFadedFailure = Boolean(
    simActive &&
      simRes &&
      !simRes.succeeded &&
      !isFocused &&
      (historyView || isVoidFailure),
  );

  const strokeColor = hasError
    ? '#dc2626'
    : simRes?.cut || simRes?.dislodged
      ? '#e11d48'
      : isVoidFailure
        ? '#94a3b8'
        : hasWarn
          ? '#f59e0b'
          : '#0d9488';

  // A theme's piece is left from its edge, so the line never runs across (or through) it.
  const lineStart =
    markers === 'standard'
      ? supporterPt
      : edgeStart(supporterPt, targetPoint, arrowScale);
  // It also stops short of what it supports: at the edge of a holding piece, or at the side
  // of the move it backs, so it never runs on under a piece or an arrow.
  const moveWidth = 4.5 * look.widthScale;
  const lineEnd =
    markers === 'standard'
      ? targetPoint
      : isSupportHold
        ? edgeEnd(lineStart, targetPoint, arrowScale)
        : stopShort(
            lineStart,
            targetPoint,
            projectedMove ? 13 : moveWidth / 2 + 5,
          );
  const supportPath = look.wobble(
    `M ${lineStart.x},${lineStart.y} L ${lineEnd.x},${lineEnd.y}`,
    unit.id,
  );
  const supportDash = look.supportDasharray ?? '8 5';
  // A look may drop the pale halo; the yellow one that marks a focused past-turn order stays.
  const showHalo = (look.halo && !glass) || (isFocused && historyView);
  const ringPaint = themedRingPaint(markers);

  return (
    <g
      pointerEvents="none"
      opacity={
        (isDimmed ? 0.22 : isFadedFailure ? FAILED_OPACITY : 1) * look.opacity
      }
      data-testid="order-arrow"
      data-order-unit={unit.id}
      data-order-type="SUPPORT"
      data-order-target={target || ''}
    >
      {projectedMove && drawProjectedMove && (
        <g data-testid="projected-support-move">
          {showHalo && (
            <>
              <path
                d={projectedPath}
                fill="none"
                stroke={projectedHalo}
                strokeWidth={projectedWidth + projectedHaloExtra}
                strokeOpacity="0.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polygon
                points={projectedMove.head}
                fill={projectedHalo}
                stroke={projectedHalo}
                strokeWidth={projectedHaloExtra}
                opacity="0.9"
                strokeLinejoin="round"
              />
            </>
          )}
          {glass ? (
            <GlassTube
              path={projectedPath}
              head={projectedMove.head}
              start={pathStart(projectedMove.path)}
              color={strokeColor}
              width={projectedWidth}
              dashArray="7 6"
              faint
            />
          ) : (
            <>
              <path
                d={projectedPath}
                fill="none"
                stroke={strokeColor}
                strokeWidth={projectedWidth}
                strokeDasharray={look.supportDasharray ?? '6 5'}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polygon
                points={projectedMove.head}
                fill={strokeColor}
                data-testid="order-arrowhead"
              />
            </>
          )}
        </g>
      )}
      {showHalo && (
        <path
          d={supportPath}
          fill="none"
          stroke={isFocused && historyView ? '#fde047' : '#ffffff'}
          strokeWidth={(isFocused && historyView ? 9 : 6) * look.widthScale}
          strokeOpacity={isFocused && historyView ? '0.9' : '0.7'}
          strokeDasharray={supportDash}
          strokeLinejoin="round"
        />
      )}
      {glass ? (
        <BubbleChain from={lineStart} to={lineEnd} color={strokeColor} />
      ) : (
        <path
          d={supportPath}
          fill="none"
          stroke={strokeColor}
          strokeWidth={(isFocused && historyView ? 5 : 3.6) * look.widthScale}
          strokeDasharray={supportDash}
          strokeLinejoin="round"
          data-testid="support-line"
        />
      )}
      {projectedMove &&
      drawProjectedMove &&
      projectedSupportCount > 0 &&
      markers !== 'standard' ? (
        <g transform={`translate(${targetPoint.x}, ${targetPoint.y})`}>
          <ThemedBadge markers={markers} count={projectedSupportCount} />
        </g>
      ) : projectedMove && drawProjectedMove && projectedSupportCount > 0 ? (
        <g transform={`translate(${targetPoint.x}, ${targetPoint.y})`}>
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
            +{projectedSupportCount}
          </text>
        </g>
      ) : (
        !projectedMove &&
        (isSupportHold ? (
          <PieceRingAt
            ctx={ctx}
            point={targetPoint}
            province={target}
            coast={supportedUnit?.coast}
            unitType={supportedUnit?.unit_type}
            radius={24}
            stroke={strokeColor}
            strokeWidth={ringPaint ? '3.4' : '2.8'}
            strokeDasharray={ringPaint?.strokeDasharray}
            strokeLinecap={ringPaint?.strokeLinecap}
          />
        ) : (
          markers === 'standard' && (
            <circle
              cx={targetPoint.x}
              cy={targetPoint.y}
              r={8}
              fill={strokeColor}
              stroke={strokeColor}
              strokeWidth="2.8"
            />
          )
        ))
      )}
      {showCutTag && markers !== 'standard' && (
        <g
          transform={`translate(${(lineStart.x + lineEnd.x) / 2}, ${
            (lineStart.y + lineEnd.y) / 2
          })`}
        >
          <ThemedTag markers={markers} text="Cut" />
        </g>
      )}
      {showCutTag && markers === 'standard' && (
        <g
          transform={`translate(${(supporterPt.x + targetPoint.x) / 2}, ${
            (supporterPt.y + targetPoint.y) / 2
          })`}
        >
          <rect
            x="-26"
            y="-9"
            width="52"
            height="18"
            rx="4"
            fill="#be123c"
            stroke="#fff"
            strokeWidth="1.2"
          />
          <text
            y="3.5"
            textAnchor="middle"
            fill="#fff"
            fontSize="9.5"
            fontWeight="800"
          >
            CUT
          </text>
        </g>
      )}
    </g>
  );
}

/** The point `gap` short of `to` on the way from `from`. */
function stopShort(
  from: { x: number; y: number },
  to: { x: number; y: number },
  gap: number,
) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  const t = Math.max(0, (dist - gap) / dist);
  return { x: from.x + dx * t, y: from.y + dy * t };
}
