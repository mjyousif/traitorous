import { memo } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power, ProvinceInfo } from '../../../types/diplomacy';
import type { BoardPieceStyle } from '../../../utils/themePieces';
import { getPieceStyleSpec, SupplyStar, usePieceScale } from '../../MapPiece';

export const SupplyCentersLayer = memo<{
  provinces: Record<string, ProvinceInfo>;
  ownership: Record<string, Power>;
  pieceStyle: BoardPieceStyle;
  occupied: string;
}>(({ provinces, ownership, pieceStyle, occupied }) => {
  const { allProvinceGeometries, layout, powerMeta } = useMapPack();
  const spec = getPieceStyleSpec(pieceStyle);
  const pieceScale = usePieceScale();
  const usesUnitPoint = spec.starAnchor === 'unit';
  // In styles that carry the star on the piece, only empty centers are drawn here
  const carried = spec.pieceCarriesStar ? new Set(occupied.split(',')) : null;
  const hasOwnershipData = Object.keys(ownership).length > 0;

  return (
    <g className="supply-centers-layer" pointerEvents="none">
      {allProvinceGeometries.map((geom) => {
        const pInfo = provinces[geom.id];
        const entry = layout[geom.id];
        const point = usesUnitPoint ? entry?.unit : entry?.star;
        if (
          !pInfo ||
          !pInfo.is_supply_center ||
          !point ||
          carried?.has(geom.id)
        )
          return null;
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
