import { useMemo, useState } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { Unit } from '../../../types/diplomacy';
import { getPieceStyleSpec } from '../../MapPiece';
import { placeOutcomeLabels } from '../utils/outcomeLabelPlacement';
import type { OrderLayerContext } from './orders/orderLayerContext';
import {
  collectOutcomeLabels,
  type LabelMarkers,
  type OutcomeLabel,
  pieceObstacles,
} from './orders/outcomeLabels';
import { ThemedBadge, ThemedTag } from './orders/themedArrows';
import { useScaledOrders } from './orders/useScaledOrders';

interface OrderOutcomeLabelsLayerProps {
  units: Unit[];
  ctx: OrderLayerContext;
}

const TAG_RED = '#be123c';
const BADGE_TEAL = '#0f766e';

/**
 * A past turn's outcome labels (✕ 1 vs 2, CUT, VOID, NO CONVOY, a failed move's +N), drawn over
 * the pieces and placed so they cover no piece and no other label. Hovering or tapping a label
 * brings it to the front, in case it still sits under another one.
 */
export function OrderOutcomeLabelsLayer({
  units,
  ctx: boardCtx,
}: OrderOutcomeLabelsLayerProps) {
  const { ctx, transform } = useScaledOrders(boardCtx);
  const { provinceGeometry, manifest } = useMapPack();
  const [raised, setRaised] = useState<string | null>(null);
  const markers = getPieceStyleSpec(ctx.pieceStyle).markers;

  const placed = useMemo(() => {
    const labels = collectOutcomeLabels(
      units,
      ctx,
      (target) => Boolean(provinceGeometry[target]),
      manifest.id,
    );
    const spots = placeOutcomeLabels(labels, pieceObstacles(units, ctx));
    return labels.map((label) => ({
      label,
      at: spots.get(label.key) ?? label.anchor,
    }));
  }, [units, ctx, provinceGeometry, manifest.id]);

  if (placed.length === 0) return null;
  const { selectedUnitId, hoveredUnitId } = ctx;
  const hasFocus = Boolean(selectedUnitId || hoveredUnitId);
  // The raised label is drawn last, so it sits on top of the rest.
  const ordered = [
    ...placed.filter((p) => p.label.key !== raised),
    ...placed.filter((p) => p.label.key === raised),
  ];

  return (
    <g
      className="order-outcome-labels-layer"
      data-testid="outcome-labels"
      transform={transform}
    >
      {ordered.map(({ label, at }) => {
        const focused =
          label.unitId === selectedUnitId || label.unitId === hoveredUnitId;
        return (
          <g
            key={label.key}
            data-testid="outcome-label"
            data-label-key={label.key}
            data-label-kind={label.kind}
            data-raised={label.key === raised ? 'true' : 'false'}
            opacity={hasFocus && !focused ? 0.22 : 1}
            onPointerEnter={(e) => {
              if (e.pointerType !== 'touch') setRaised(label.key);
            }}
            onPointerDown={(e) => {
              if (e.pointerType === 'touch') setRaised(label.key);
            }}
          >
            <Leader label={label} at={at} />
            <g transform={`translate(${at.x}, ${at.y})`}>
              <LabelBody label={label} markers={markers} />
            </g>
          </g>
        );
      })}
    </g>
  );
}

/** A thin line back to the order, when the label had to step well away from it. */
function Leader({
  label,
  at,
}: {
  label: OutcomeLabel;
  at: { x: number; y: number };
}) {
  const { anchor } = label;
  if (Math.hypot(at.x - anchor.x, at.y - anchor.y) < label.height) return null;
  const color = label.kind === 'tag' ? TAG_RED : BADGE_TEAL;
  return (
    <g pointerEvents="none" data-testid="outcome-label-leader">
      <line
        x1={anchor.x}
        y1={anchor.y}
        x2={at.x}
        y2={at.y}
        stroke="#ffffff"
        strokeWidth={3}
        strokeOpacity={0.8}
        strokeLinecap="round"
      />
      <line
        x1={anchor.x}
        y1={anchor.y}
        x2={at.x}
        y2={at.y}
        stroke={color}
        strokeWidth={1.4}
        strokeLinecap="round"
      />
      <circle cx={anchor.x} cy={anchor.y} r={2.6} fill={color} />
    </g>
  );
}

function LabelBody({
  label,
  markers,
}: {
  label: OutcomeLabel;
  markers: LabelMarkers;
}) {
  if (label.kind === 'badge') {
    if (markers !== 'standard') {
      return (
        <ThemedBadge markers={markers} count={Number(label.text.slice(1))} />
      );
    }
    return (
      <>
        <rect
          x={-label.width / 2}
          y={-label.height / 2}
          width={label.width}
          height={label.height}
          rx={label.height / 2}
          fill={BADGE_TEAL}
          stroke="#fef3c7"
          strokeWidth="1.8"
        />
        <text
          y="4.5"
          textAnchor="middle"
          fill="#ffffff"
          fontSize="12"
          fontWeight="800"
        >
          {label.text}
        </text>
      </>
    );
  }
  if (markers !== 'standard') {
    return <ThemedTag markers={markers} text={label.text} />;
  }
  return (
    <>
      <rect
        x={-label.width / 2}
        y={-label.height / 2}
        width={label.width}
        height={label.height}
        rx="5"
        fill={TAG_RED}
        stroke="#fff"
        strokeWidth="1.4"
      />
      <text
        y="3.6"
        textAnchor="middle"
        fill="#fff"
        fontSize="10"
        fontWeight="800"
      >
        {label.text}
      </text>
    </>
  );
}
