import { memo } from 'react';
import { ALL_PROVINCE_GEOMETRIES } from '../../../data/europeMapGeometry';
import { getMapLayout } from '../../../data/mapLayouts';
import {
  POWER_METADATA,
  type Power,
  type ProvinceInfo,
} from '../../../types/diplomacy';
import type { PieceStyle } from '../../../utils/displayPrefs';
import { getPieceStyleSpec, SupplyStar } from '../../MapPiece';

export const SupplyCentersLayer = memo<{
  provinces: Record<string, ProvinceInfo>;
  ownership: Record<string, Power>;
  pieceStyle: PieceStyle;
  occupied: string;
}>(({ provinces, ownership, pieceStyle, occupied }) => {
  const spec = getPieceStyleSpec(pieceStyle);
  const layout = getMapLayout(pieceStyle);
  const usesUnitPoint = spec.starMode !== 'separate';
  // In Star seat the unit carries the star, so only empty centers are drawn here
  const carried =
    spec.starMode === 'carried-on-unit' ? new Set(occupied.split(',')) : null;
  const hasOwnershipData = Object.keys(ownership).length > 0;

  return (
    <g className="supply-centers-layer" pointerEvents="none">
      {ALL_PROVINCE_GEOMETRIES.map((geom) => {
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
              ownerColor={owner ? POWER_METADATA[owner].color : undefined}
              scale={spec.starScale}
            />
          </g>
        );
      })}
    </g>
  );
});
