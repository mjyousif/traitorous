import type React from 'react';
import { getPowerMeta } from '../../../map/mapPackStore';
import type { Order, Power } from '../../../types/diplomacy';
import type { Point } from '../../../types/mapPack';
import { isChosenWaive } from '../../../utils/orderHelpers';
import type {
  BoardPieceStyle,
  BoardUnitMark,
} from '../../../utils/themePieces';
import {
  MapPiece,
  type PieceFrame,
  PieceHitArea,
  PieceLift,
  PieceOutline,
  pieceTransform,
  usePieceScale,
} from '../../MapPiece';
import type { PieceGeometry } from '../hooks/usePieceGeometry';
import tokenStyles from './units/UnitToken.module.css';

interface BuildTokensLayerProps {
  /** Home centres with a build slot drawn this winter, with the power that builds there. */
  buildHomes: Record<string, Power>;
  orders: Record<string, Order>;
  selectedUnitId: string | null;
  hoveredUnitId: string | null;
  pieceStyle: BoardPieceStyle;
  unitMark: BoardUnitMark;
  getProvincePoint: PieceGeometry['getProvincePoint'];
  /** Centre of the province's map label, used to flip the build pill clear of the name. */
  getProvinceNamePoint?: (province: string) => Point | undefined;
  describePiece: PieceGeometry['describePiece'];
  touchHitRadius: (pieceId: string, frame: PieceFrame) => number;
  /** True after a drag, so the click that ends it selects nothing. */
  dragMovedRef: React.RefObject<boolean>;
  onSelectUnit: (unitId: string | null) => void;
  onHoverUnit: (unitId: string | null) => void;
}

/**
 * A winter's build slots: the piece being built, "+ BUILD HERE" while undecided, or a quiet
 * "WAIVED" once the player leaves it empty, on its home centre and coast. A slot is selected like a unit, to open its build menu.
 */
export function BuildTokensLayer({
  buildHomes,
  orders,
  selectedUnitId,
  hoveredUnitId,
  pieceStyle,
  unitMark,
  getProvincePoint,
  getProvinceNamePoint,
  describePiece,
  touchHitRadius,
  dragMovedRef,
  onSelectUnit,
  onHoverUnit,
}: BuildTokensLayerProps) {
  const pieceScale = usePieceScale();
  return (
    <g className="build-tokens-layer">
      {Object.entries(buildHomes).map(([homeProv, pwr]) => {
        const bId = `BUILD_${pwr}_${homeProv}`;
        const bOrder = orders[bId];
        const isSelected = selectedUnitId === bId;
        const isHovered = hoveredUnitId === bId;
        const isWaived = bOrder?.order_type === 'WAIVE';
        const isDeclined = isChosenWaive(bOrder);
        const uType = bOrder?.unit_type || 'A';
        const cst = uType === 'F' ? bOrder?.origin_coast : null;
        const pt = getProvincePoint(homeProv, cst);
        const namePt = getProvinceNamePoint?.(homeProv);
        const meta = getPowerMeta(pwr);
        const buildPiece = describePiece(homeProv, cst);
        const labelSitsBelow =
          namePt !== undefined &&
          namePt.y > pt.y &&
          namePt.y - pt.y < 52 &&
          Math.abs(namePt.x - pt.x) < 60;
        const pillY = labelSitsBelow
          ? buildPiece.frame.steppedAsideBannerY
          : buildPiece.frame.bannerY;
        const buildLabel = `BUILD ${uType}${cst ? `/${cst}` : ''}`;
        const buildPillWidth = cst ? 64 : 52;

        return (
          <g
            key={bId}
            transform={pieceTransform(pt, pieceScale)}
            className={tokenStyles.mapUnitToken}
            data-testid="build-token"
            data-build-id={bId}
            data-home-province={homeProv}
            data-power={pwr}
            data-waived={isDeclined ? 'true' : undefined}
            onClick={(e) => {
              e.stopPropagation();
              if (dragMovedRef.current) return;
              onSelectUnit(isSelected ? null : bId);
            }}
            onPointerEnter={(e) => {
              if (e.pointerType !== 'touch') onHoverUnit(bId);
            }}
            onPointerLeave={(e) => {
              if (e.pointerType !== 'touch') onHoverUnit(null);
            }}
          >
            <PieceHitArea
              frame={buildPiece.frame}
              minRadius={touchHitRadius(bId, buildPiece.frame)}
            />
            {/* A waived slot has no piece to lift, so picking it still rings it */}
            {isWaived && (isSelected || isHovered) && (
              <PieceOutline
                frame={buildPiece.frame}
                radius={28}
                fill="rgba(34, 197, 94, 0.25)"
                stroke="#22c55e"
                strokeWidth="3.5"
              />
            )}
            <PieceOutline
              frame={buildPiece.frame}
              unitType={isWaived ? undefined : uType}
              radius={23}
              fill={
                isWaived
                  ? 'rgba(100, 116, 139, 0.2)'
                  : 'rgba(22, 163, 74, 0.22)'
              }
              stroke={isWaived ? '#64748b' : '#16a34a'}
              strokeWidth="2.6"
              strokeDasharray="5 3"
            />
            {!isWaived ? (
              <>
                <PieceLift
                  lift={isSelected ? 'selected' : isHovered ? 'hovered' : null}
                >
                  <MapPiece
                    style={pieceStyle}
                    mark={unitMark}
                    unitType={uType}
                    color={meta.color}
                    variant="build"
                    rim="#4ade80"
                  />
                </PieceLift>
                <g transform={`translate(0, ${pillY})`}>
                  <rect
                    x={-buildPillWidth / 2}
                    y="-8"
                    width={buildPillWidth}
                    height="16"
                    rx="4"
                    fill="#15803d"
                    stroke="#fef3c7"
                    strokeWidth="1.2"
                  />
                  <text
                    y="3.5"
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="8.5"
                    fontWeight="800"
                  >
                    {buildLabel}
                  </text>
                </g>
              </>
            ) : (
              <g transform={`translate(0, ${pillY})`}>
                <rect
                  x={isDeclined ? -24 : -36}
                  y="-8"
                  width={isDeclined ? 48 : 72}
                  height="16"
                  rx="4"
                  fill="#334155"
                  stroke={isDeclined ? '#64748b' : '#cbd5e1'}
                  strokeWidth="1.2"
                />
                <text
                  y="3.5"
                  textAnchor="middle"
                  fill={isDeclined ? '#cbd5e1' : '#e2e8f0'}
                  fontSize="8.5"
                  fontWeight="800"
                >
                  {isDeclined ? 'WAIVED' : '+ BUILD HERE'}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}
