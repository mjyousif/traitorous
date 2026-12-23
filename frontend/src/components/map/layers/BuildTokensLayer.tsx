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
  getPieceStyleSpec,
  MapPiece,
  type PieceFrame,
  PieceHitArea,
  PieceLift,
  pieceTransform,
  usePieceScale,
} from '../../MapPiece';
import type { PieceGeometry } from '../hooks/usePieceGeometry';
import { UNIT_MARKERS } from './units/markers';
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

const EMPTY_LABEL = '+ BUILD HERE';

/**
 * A winter's build slots: the piece being built, "+ BUILD HERE" while undecided, or a quiet
 * "WAIVED" once the player leaves it empty, on its home centre and coast. In 1901 an undecided slot is a walnut block
 * whose label waits for a hover or a selection. A slot is selected like a unit, to open its build menu.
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
  const markers = UNIT_MARKERS[getPieceStyleSpec(pieceStyle).markers];
  let topLabel: React.ReactNode = null;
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
        const lift = isSelected ? 'selected' : isHovered ? 'hovered' : null;
        const isUndecided = isWaived && !isDeclined;
        // Drawn after every slot below, so a neighbour's block never covers it.
        const labelOnTop = isUndecided && markers.quietEmptySlots;
        if (labelOnTop && lift) {
          topLabel = (
            <g
              transform={pieceTransform(pt, pieceScale)}
              pointerEvents="none"
              data-testid="build-slot-label"
            >
              <g transform={`translate(0, ${pillY})`}>
                <markers.BuildBanner kind="empty" label={EMPTY_LABEL} />
              </g>
            </g>
          );
        }
        const buildLabel = `BUILD ${uType}${cst ? `/${cst}` : ''}`;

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
            <markers.BuildRing
              frame={buildPiece.frame}
              unitType={isWaived ? undefined : uType}
              empty={isWaived}
              waived={isDeclined}
              highlighted={isSelected || isHovered}
            />
            {!isWaived ? (
              <>
                <PieceLift lift={lift}>
                  <MapPiece
                    style={pieceStyle}
                    mark={unitMark}
                    unitType={uType}
                    color={meta.color}
                    variant="build"
                    rim={markers.buildRim}
                  />
                </PieceLift>
                <g transform={`translate(0, ${pillY})`}>
                  <markers.BuildBanner kind="build" label={buildLabel} />
                </g>
              </>
            ) : labelOnTop ? null : (
              <g transform={`translate(0, ${pillY})`}>
                <markers.BuildBanner
                  kind={isDeclined ? 'waived' : 'empty'}
                  label={isDeclined ? 'WAIVED' : EMPTY_LABEL}
                />
              </g>
            )}
          </g>
        );
      })}
      {topLabel}
    </g>
  );
}
