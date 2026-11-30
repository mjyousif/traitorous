import { memo } from 'react';
import { ALL_PROVINCE_GEOMETRIES } from '../../../data/europeMapGeometry';
import {
  CANONICAL_COAST_TAGS_SVG,
  getMapLayout,
  type MapNamePlacement,
} from '../../../data/mapLayouts';
import { NAME_TYPOGRAPHY } from '../../../data/mapNameTypography';
import { MAP_NAME_FONT } from '../../../data/mapTextMetrics';
import type { ProvinceInfo } from '../../../types/diplomacy';
import type { PieceStyle } from '../../../utils/displayPrefs';
import { getPieceStyleSpec } from '../../MapPiece';
import styles from './MapNamesLayer.module.css';

interface NameLine {
  text: string;
  size: number;
  spacing: number;
  /** Offset of the line's centre from the name's centre, along the name's own axis. */
  dy: number;
}

/**
 * The lines a name is set on. A name with a `wrap` breaks after its first words,
 * unless it is too short to break (an abbreviation such as "ENG").
 */
function nameLines(text: string, placement: MapNamePlacement): NameLine[] {
  const spacing = placement.spacing ?? 0;
  const { wrap } = placement;
  const words = text.split(' ');
  if (!wrap || words.length <= wrap.after) {
    return [{ text, size: placement.size, spacing, dy: 0 }];
  }
  return [
    {
      text: words.slice(0, wrap.after).join(' '),
      size: placement.size,
      spacing,
      dy: -wrap.leading / 2,
    },
    {
      text: words.slice(wrap.after).join(' '),
      size: wrap.size2 ?? placement.size,
      spacing: wrap.spacing2 ?? spacing,
      dy: wrap.leading / 2,
    },
  ];
}

/**
 * Province names, fitted onto the shared canonical layout for every piece style.
 * Every named province (land, coast and sea) is drawn the same way from the province
 * table's `name`; only its type's typography differs. The table already holds the
 * codes instead of names when the player chose abbreviations. Coast tags
 * (NC/SC/EC) are the one shared decoration.
 */
export const MapNamesLayer = memo<{
  pieceStyle: PieceStyle;
  provinces: Record<string, ProvinceInfo>;
  occupied: string;
}>(({ pieceStyle, provinces, occupied }) => {
  const spec = getPieceStyleSpec(pieceStyle);
  const layout = getMapLayout(pieceStyle);
  const hidden = spec.replacesOccupiedName
    ? new Set(occupied.split(','))
    : null;

  return (
    <g className="authentic-names-layer" pointerEvents="none">
      <g dangerouslySetInnerHTML={{ __html: CANONICAL_COAST_TAGS_SVG }} />
      {ALL_PROVINCE_GEOMETRIES.map((geom) => {
        const placement = layout[geom.id]?.name;
        const pInfo = provinces[geom.id];
        if (!placement || !pInfo) return null;
        const typography = NAME_TYPOGRAPHY[pInfo.type];
        // A piece that stands in for the name takes over on land; a fleet's piece
        // sits on the sea's unit slot, so the sea's name stays.
        if (hidden?.has(geom.id) && pInfo.type !== 'SEA') return null;

        const shown = typography.uppercase
          ? pInfo.name.toUpperCase()
          : pInfo.name;
        const lines = nameLines(shown, placement);
        return (
          <g
            key={`name_${geom.id}`}
            transform={`translate(${placement.x}, ${placement.y}) rotate(${placement.angle})`}
          >
            {lines.map((line) => (
              <text
                key={line.text}
                className={
                  typography.halo ? styles.mapProvinceName : styles.mapSeaName
                }
                x={line.spacing / 2}
                y={line.dy}
                textAnchor="middle"
                dominantBaseline="central"
                fontFamily={MAP_NAME_FONT}
                fontStyle={typography.fontStyle}
                fontWeight={typography.fontWeight}
                fontSize={line.size}
                letterSpacing={line.spacing || undefined}
              >
                {line.text}
              </text>
            ))}
          </g>
        );
      })}
    </g>
  );
});
