import { memo } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power, ProvinceInfo } from '../../../types/diplomacy';
import type { BoardPieceStyle } from '../../../utils/themePieces';
import { getPieceStyleSpec, SupplyStar, usePieceScale } from '../../MapPiece';

export const SupplyCentersLayer = memo<{
  provinces: Record<string, ProvinceInfo>;
  ownership: Record<string, Power>;
  pieceStyle: BoardPieceStyle;
}>(({ provinces, ownership, pieceStyle }) => {
  const { allProvinceGeometries, layout, powerMeta } = useMapPack();
  const spec = getPieceStyleSpec(pieceStyle);
  const pieceScale = usePieceScale();
  const hasOwnershipData = Object.keys(ownership).length > 0;

  return (
    <g className="supply-centers-layer" pointerEvents="none">
      {allProvinceGeometries.map((geom) => {
        const pInfo = provinces[geom.id];
        const point = layout[geom.id]?.star;
        if (!pInfo || !pInfo.is_supply_center || !point) return null;
        const owner =
          ownership[geom.id] ||
          (hasOwnershipData ? undefined : pInfo.home_power);
        return (
          <g
            key={`sc_${geom.id}`}
            transform={`translate(${point.x}, ${point.y})`}
          >
            <SupplyStar
              ownerColor={owner ? powerMeta[owner]?.color : undefined}
              scale={spec.baseSize * pieceScale}
            />
          </g>
        );
      })}
    </g>
  );
});
