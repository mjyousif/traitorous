import { memo } from 'react';
import { ALL_PROVINCE_GEOMETRIES } from '../../../data/europeMapGeometry';
import { getMapLayout, getSharedMapNamesSvg } from '../../../data/mapLayouts';
import { MAP_NAME_FONT } from '../../../data/mapTextMetrics';
import type { ProvinceInfo } from '../../../types/diplomacy';
import type { PieceStyle, TerritoryNames } from '../../../utils/displayPrefs';
import { getPieceStyleSpec } from '../../MapPiece';
import styles from './MapNamesLayer.module.css';

/**
 * Province names, fitted onto the shared canonical layout for every piece style.
 */
export const MapNamesLayer = memo<{
  pieceStyle: PieceStyle;
  territoryNames?: TerritoryNames;
  provinces: Record<string, ProvinceInfo>;
  occupied: string;
}>(({ pieceStyle, territoryNames = 'full', provinces, occupied }) => {
  const spec = getPieceStyleSpec(pieceStyle);
  const layout = getMapLayout(pieceStyle);
  const hidden = spec.replacesOccupiedName
    ? new Set(occupied.split(','))
    : null;

  return (
    <g className="authentic-names-layer" pointerEvents="none">
      <g
        dangerouslySetInnerHTML={{
          __html: getSharedMapNamesSvg(pieceStyle, territoryNames),
        }}
      />
      {ALL_PROVINCE_GEOMETRIES.map((geom) => {
        const placement = layout[geom.id]?.name;
        const pInfo = provinces[geom.id];
        if (!placement || !pInfo || hidden?.has(geom.id)) return null;

        return (
          <g
            key={`name_${geom.id}`}
            transform={`translate(${placement.x}, ${placement.y}) rotate(${placement.angle})`}
          >
            <text
              className={styles.mapProvinceName}
              x={0}
              textAnchor="middle"
              dominantBaseline="central"
              fontFamily={MAP_NAME_FONT}
              fontWeight="700"
              fontSize={placement.size}
            >
              {pInfo.name}
            </text>
          </g>
        );
      })}
    </g>
  );
});
