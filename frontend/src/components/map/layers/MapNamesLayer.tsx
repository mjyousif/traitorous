import { type CSSProperties, memo } from 'react';
import { MAP_NAME_FONT } from '../../../data/mapTextMetrics';
import { showsAbbreviations } from '../../../data/provinceAbbreviations';
import { useMapPack } from '../../../map/mapPackStore';
import type { ProvinceInfo } from '../../../types/diplomacy';
import type { MapNamePlacement, NameTypography } from '../../../types/mapPack';
import type { BoardPieceStyle } from '../../../utils/themePieces';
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
  pieceStyle: BoardPieceStyle;
  provinces: Record<string, ProvinceInfo>;
  occupied: string;
}>(({ pieceStyle, provinces, occupied }) => {
  const { allProvinceGeometries, layout, style } = useMapPack();
  const spec = getPieceStyleSpec(pieceStyle);
  const hidden = spec.replacesOccupiedName
    ? new Set(occupied.split(','))
    : null;
  const coastTagsSvg = style.coastTags.map((tag) => tag.svg).join('');
  const abbreviated = showsAbbreviations(provinces);

  return (
    <g className="authentic-names-layer" pointerEvents="none">
      {coastTagsSvg && (
        <g
          className={styles.coastTags}
          style={coastTagInk(style.typography.COAST)}
          data-ink={style.typography.COAST?.color ? '' : undefined}
          data-font={style.typography.COAST?.fontFamily ? '' : undefined}
          dangerouslySetInnerHTML={{ __html: coastTagsSvg }}
        />
      )}
      {allProvinceGeometries.map((geom) => {
        const placement = layout[geom.id]?.name;
        const pInfo = provinces[geom.id];
        if (!placement || !pInfo) return null;
        const typography = style.typography[pInfo.type];
        // A piece that stands in for the name takes over on land; a fleet's piece
        // sits on the sea's unit slot, so the sea's name stays.
        if (hidden?.has(geom.id) && pInfo.type !== 'SEA') return null;

        const shown = typography.uppercase
          ? pInfo.name.toUpperCase()
          : pInfo.name;
        // Abbreviations of a type share one size, so "HEL" reads like "NTH".
        const setAt =
          abbreviated && typography.abbreviationSize
            ? {
                ...placement,
                size: typography.abbreviationSize,
                spacing: typography.abbreviationSpacing ?? placement.spacing,
              }
            : placement;
        const lines = nameLines(shown, setAt);
        // A code may sit a little apart from, or at another angle to, the full name.
        const [dx, dy] = (abbreviated && placement.abbreviationOffset) || [
          0, 0,
        ];
        const angle =
          abbreviated && placement.abbreviationAngle !== undefined
            ? placement.abbreviationAngle
            : placement.angle;
        return (
          <g
            key={`name_${geom.id}`}
            transform={`translate(${placement.x + dx}, ${placement.y + dy}) rotate(${angle})`}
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
                style={nameInk(typography)}
                fontFamily={typography.fontFamily ?? MAP_NAME_FONT}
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

/** A look's own ink and halo, as inline style so it beats the module's defaults. */
function nameInk(typography: NameTypography): CSSProperties | undefined {
  if (!typography.color && !typography.haloColor) return undefined;
  return {
    fill: typography.color ?? undefined,
    stroke: typography.halo ? (typography.haloColor ?? undefined) : undefined,
  };
}

/**
 * Coast tags ("NC", "SC") are the pack's own SVG with their ink set inline, so a look's coast
 * ink and font reach them through custom properties the module applies over that.
 */
function coastTagInk(typography: NameTypography | undefined) {
  if (!typography?.color && !typography?.fontFamily) return undefined;
  return {
    '--coast-tag-ink': typography.color ?? undefined,
    '--coast-tag-font': typography.fontFamily ?? undefined,
  } as CSSProperties;
}
