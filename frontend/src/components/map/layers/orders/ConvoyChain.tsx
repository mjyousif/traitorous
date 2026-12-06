import type { Unit } from '../../../../types/diplomacy';
import { getPieceStyleSpec } from '../../../MapPiece';
import { useArrowStyle } from './arrowStyle';
import type { OrderLayerContext } from './orderLayerContext';
import { PieceRingAt } from './PieceRingAt';
import { themedRingPaint } from './themedArrows';

/** A fleet's convoy: a dashed line from the army through the fleet to the shore, and a ring on the fleet. */
export function ConvoyChain({
  unit,
  target,
  auxOrigin,
  ctx,
}: {
  unit: Unit;
  /** The order's target, checked by the layer. */
  target: string;
  /** The unit the order is for, checked by the layer. */
  auxOrigin: string;
  ctx: OrderLayerContext;
}) {
  const {
    getUnitPoint,
    getProvincePoint,
    issuesByUnit,
    selectedUnitId,
    hoveredUnitId,
    historyView = false,
    pieceStyle,
  } = ctx;
  // The 1901 theme rings a convoying block in dotted ivory, Aero a bubble in white beads.
  const markers = getPieceStyleSpec(pieceStyle).markers;
  const ringPaint = themedRingPaint(markers);
  const fleetPt = getUnitPoint(unit);
  const armyPt = getProvincePoint(auxOrigin);
  const destPt = getProvincePoint(target);
  const hasIssue = Boolean(
    issuesByUnit[unit.id]?.some((i) => i.severity !== 'info'),
  );
  const isFocused = unit.id === selectedUnitId || unit.id === hoveredUnitId;
  const hasHistoryFocus = Boolean(
    historyView && (hoveredUnitId || selectedUnitId),
  );
  const isDimmed = hasHistoryFocus && !isFocused;
  const look = useArrowStyle();
  const chainPath = look.wobble(
    `M ${armyPt.x},${armyPt.y} L ${fleetPt.x},${fleetPt.y} L ${destPt.x},${destPt.y}`,
    unit.id,
  );

  return (
    <g
      pointerEvents="none"
      opacity={(isDimmed ? 0.22 : 1) * look.opacity}
      data-testid="order-arrow"
      data-order-unit={unit.id}
      data-order-type="CONVOY"
      data-order-target={target || ''}
    >
      {isFocused && historyView && (
        <path
          d={chainPath}
          fill="none"
          stroke="#fde047"
          strokeWidth={8.5 * look.widthScale}
          strokeOpacity="0.9"
          strokeLinecap="round"
        />
      )}
      <path
        d={chainPath}
        fill="none"
        stroke={hasIssue ? '#f59e0b' : '#0284c7'}
        strokeWidth={(isFocused && historyView ? 5.2 : 4.2) * look.widthScale}
        strokeDasharray={look.supportDasharray ?? '9 6'}
        strokeLinejoin="round"
      />
      {ringPaint && !(isFocused && historyView) && !hasIssue ? (
        <>
          {markers === 'glass' && (
            <PieceRingAt
              ctx={ctx}
              point={fleetPt}
              province={unit.province}
              coast={unit.coast}
              unitType={unit.unit_type}
              radius={26}
              stroke="#38bdf8"
              strokeWidth="5.6"
              {...ringPaint}
            />
          )}
          <PieceRingAt
            ctx={ctx}
            point={fleetPt}
            province={unit.province}
            coast={unit.coast}
            unitType={unit.unit_type}
            radius={26}
            stroke={markers === 'glass' ? '#ffffff' : '#efe2c4'}
            strokeWidth={markers === 'glass' ? '3.8' : '3'}
            {...ringPaint}
          />
        </>
      ) : (
        <PieceRingAt
          ctx={ctx}
          point={fleetPt}
          province={unit.province}
          coast={unit.coast}
          unitType={unit.unit_type}
          radius={26}
          stroke={
            isFocused && historyView
              ? '#fde047'
              : hasIssue
                ? '#f59e0b'
                : '#0284c7'
          }
          strokeWidth={isFocused && historyView ? '3.5' : '2.5'}
          strokeDasharray="5 4"
        />
      )}
    </g>
  );
}
