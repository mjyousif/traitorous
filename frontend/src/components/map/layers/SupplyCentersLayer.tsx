import { memo } from 'react';
import { useMatchRules } from '../../../hooks/useMatchRules';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power, ProvinceInfo } from '../../../types/diplomacy';
import { displayedOwner } from '../../../utils/displayedOwner';
import type { BoardPieceStyle } from '../../../utils/themePieces';
import { getPieceStyleSpec, SupplyStar, usePieceScale } from '../../MapPiece';
import { useZoomScale } from '../../pieces/pieceScale';
import { SupplyPin } from '../../pieces/SupplyPin';

export const SupplyCentersLayer = memo<{
  provinces: Record<string, ProvinceInfo>;
  ownership: Record<string, Power>;
  pieceStyle: BoardPieceStyle;
}>(({ provinces, ownership, pieceStyle }) => {
  const { allProvinceGeometries, layout, powerMeta, style } = useMapPack();
  const pin = style.theme.supplyPin;
  const spec = getPieceStyleSpec(pieceStyle);
  const pieceScale = usePieceScale();
  const hasOwnershipData = Object.keys(ownership).length > 0;
  const { inactive } = useMatchRules();

  return (
    <g className="supply-centers-layer" pointerEvents="none">
      {allProvinceGeometries.map((geom) => {
        const pInfo = provinces[geom.id];
        const point = layout[geom.id]?.star;
        if (!pInfo || !pInfo.is_supply_center || !point) return null;
        const owner = displayedOwner(
          geom.id,
          pInfo,
          ownership,
          hasOwnershipData,
          inactive,
        );
        return (
          <g
            key={`sc_${geom.id}`}
            transform={`translate(${point.x}, ${point.y})`}
          >
            {pin ? (
              <SupplyPin
                pin={pin}
                isHome={Boolean(pInfo.home_power)}
                ownerColor={owner ? powerMeta[owner]?.color : undefined}
                scale={spec.baseSize * pieceScale}
              />
            ) : (
              <SupplyStar
                ownerColor={owner ? powerMeta[owner]?.color : undefined}
                scale={spec.baseSize * pieceScale}
              />
            )}
          </g>
        );
      })}
    </g>
  );
});
