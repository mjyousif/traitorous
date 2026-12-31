import { type CSSProperties, memo, useId } from 'react';
import { MAP_NAME_FONT } from '../../../data/mapTextMetrics';
import { showsAbbreviations } from '../../../data/provinceAbbreviations';
import { useMapPack } from '../../../map/mapPackStore';
import type { ProvinceInfo } from '../../../types/diplomacy';
import type { NameTypography } from '../../../types/mapLook';
import type { MapNamePlacement } from '../../../types/mapPack';
import { useZoomScale } from '../../pieces/pieceScale';
import { InlineSvg } from '../../ui/InlineSvg';
import styles from './MapNamesLayer.module.css';

interface NameLine {
  text: string;
  size: number;
  spacing: number;
  /** Offset of the line's center from the name's center, along the name's own axis. */
  dy: number;
}

/** A line this long takes the whole of its placement's `bend`; a shorter one bends less. */
const FULL_BEND_LENGTH = 180;
const LABEL_ZOOM_EXPONENT = 0.4;

/** Counter-scales label text in map units as the camera zooms in. */
function labelScale(zoomScale: number): number {
  if (zoomScale >= 1) return 1;
  const zoom = zoomScale ** (-1 / 0.35);
  return zoom ** -LABEL_ZOOM_EXPONENT;
}

/** The curve a line is set along: its ends stay put while its middle moves by about `bend`. */
function curvePath({ text, size, spacing, dy }: NameLine, bend: number) {
  const length = text.length * (size * 0.6 + spacing);
  const b = bend * Math.min(1, length / FULL_BEND_LENGTH);
  const half = length / 2 + 14;
  const [end, middle] = [dy - b / 4, dy + (b * 3) / 4].map((v) => v.toFixed(1));
  return `M${(-half).toFixed(1)} ${end}Q0 ${middle} ${half.toFixed(1)} ${end}`;
}

/** A type's typography with its own setting for supply centers laid over it. */
function typographyFor(
  { supplyCenter, ...typography }: NameTypography,
  isSupplyCenter: boolean,
): NameTypography {
  if (!supplyCenter || !isSupplyCenter) return typography;
  return {
    ...typography,
    fontWeight: supplyCenter.fontWeight ?? typography.fontWeight,
    uppercase: supplyCenter.uppercase ?? typography.uppercase,
    sizeScale: supplyCenter.sizeScale ?? typography.sizeScale,
    letterSpacing: supplyCenter.letterSpacing ?? typography.letterSpacing,
  };
}

/** Where a name is set in this typography: at the look's scale, on a curve if it asks for one. */
function placementFor(
  placement: MapNamePlacement,
  typography: NameTypography,
): MapNamePlacement {
  const scale = typography.sizeScale ?? 1;
  const { wrap } = placement;
  return {
    ...placement,
    size: placement.size * scale,
    spacing:
      (typography.curved ? placement.bendSpacing : undefined) ??
      placement.spacing ??
      typography.letterSpacing ??
      undefined,
    wrap: wrap && {
      ...wrap,
      leading: wrap.leading * scale,
      size2: wrap.size2 && wrap.size2 * scale,
    },
  };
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
  provinces: Record<string, ProvinceInfo>;
}>(({ provinces }) => {
  const { allProvinceGeometries, layout, style } = useMapPack();
  const coastTagsSvg = style.coastTags.map((tag) => tag.svg).join('');
  const abbreviated = showsAbbreviations(provinces);
  const curveId = useId().replace(/:/g, '');
  const textScale = labelScale(useZoomScale());

  return (
    <g className="authentic-names-layer" pointerEvents="none">
      {coastTagsSvg && (
        <InlineSvg
          className={styles.coastTags}
          style={coastTagInk(style.typography.COAST)}
          data-ink={style.typography.COAST?.color ? '' : undefined}
          data-font={style.typography.COAST?.fontFamily ? '' : undefined}
          markup={coastTagsSvg}
        />
      )}
      {allProvinceGeometries.map((geom) => {
        const set = layout[geom.id]?.name;
        const pInfo = provinces[geom.id];
        if (!set || !pInfo) return null;
        const typography = typographyFor(
          style.typography[pInfo.type],
          pInfo.is_supply_center,
        );
        const placement = placementFor(set, typography);
        // A code is too short to curve.
        const bend = (typography.curved && !abbreviated && placement.bend) || 0;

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
            transform={`translate(${placement.x + dx}, ${placement.y + dy}) rotate(${angle})${textScale === 1 ? '' : ` scale(${textScale})`}`}
          >
            {bend !== 0 && (
              <defs>
                {lines.map((line, i) => (
                  <path
                    key={line.text}
                    id={`${curveId}${geom.id}${i}`}
                    d={curvePath(line, bend)}
                  />
                ))}
              </defs>
            )}
            {lines.map((line, i) => (
              <text
                key={line.text}
                className={
                  typography.halo ? styles.mapProvinceName : styles.mapSeaName
                }
                x={bend ? undefined : line.spacing / 2}
                y={bend ? undefined : line.dy}
                textAnchor="middle"
                dominantBaseline="central"
                style={nameInk(typography)}
                fontFamily={typography.fontFamily ?? MAP_NAME_FONT}
                fontStyle={typography.fontStyle}
                fontWeight={typography.fontWeight}
                fontSize={line.size}
                letterSpacing={line.spacing || undefined}
              >
                {bend ? (
                  <textPath
                    href={`#${curveId}${geom.id}${i}`}
                    startOffset="50%"
                  >
                    {line.text}
                  </textPath>
                ) : (
                  line.text
                )}
              </text>
            ))}
          </g>
        );
      })}
    </g>
  );
});

/** A look's own ink and halo, as inline style so it beats the module's defaults. */
function nameInk({
  color,
  halo,
  haloColor,
  haloWidth,
}: NameTypography): CSSProperties | undefined {
  if (!color && !haloColor && !haloWidth) return undefined;
  return {
    fill: color ?? undefined,
    ...(halo && {
      stroke: haloColor ?? undefined,
      strokeWidth: haloWidth ?? undefined,
    }),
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
