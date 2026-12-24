import { memo } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power } from '../../../types/diplomacy';
import type { ProvinceGeometry } from '../../../types/mapPack';
import { highlightInks, litFill } from './highlightInks';
import { powerHatchId } from './PowerHatchPatternDefs';
import styles from './ProvincePolygon.module.css';

/** How strongly painted land under the pointer takes its owner's stronger colour. */
const PAINTED_HOVER_OPACITY = 0.34;

export interface ProvincePolygonProps {
  geom: ProvinceGeometry;
  isSea: boolean;
  owner: Power | null;
  /** The board's picture already shows this province in its owner's colour. */
  isPainted?: boolean;
  isReachable: boolean;
  reachableColor?: 'green' | 'blue' | 'outline';
  allowedCoastsStr: string;
  showFleetCoasts: boolean;
  isHovered: boolean;
  isHighlighted: boolean;
  hasWarning: boolean;
  isMoveIncompatible?: boolean;
  isMoveCompatible?: boolean;
  /** SVG <pattern> id for alternating pre/post ownership stripes on past turns. */
  changePatternId?: string;
  useNativeBorders?: boolean;
  onClickProvince: (provId: string, explicitCoast?: string | null) => void;
  onHoverProvince: (provId: string | null) => void;
}

export const ProvincePolygon = memo<ProvincePolygonProps>(
  ({
    geom,
    isSea,
    owner,
    isPainted = false,
    isReachable,
    reachableColor = 'green',
    allowedCoastsStr,
    showFleetCoasts,
    isHovered,
    isHighlighted,
    hasWarning,
    isMoveIncompatible = false,
    isMoveCompatible = false,
    changePatternId,
    useNativeBorders = false,
    onClickProvince,
    onHoverProvince,
  }) => {
    const { art, powerMeta, powerStyles, style } = useMapPack();
    const { theme } = style;
    const hasBgArt = Boolean(art.background);
    let fill = 'transparent';
    let fillOpacity = 0;
    const inks = highlightInks(theme.highlights);

    const isBlueReachable = isReachable && reachableColor === 'blue';
    // A convoy that needs another power's fleet: dashed outline only, the fill stays as is
    const isOutlineReachable = isReachable && reachableColor === 'outline';
    const isFilledReachable = isReachable && !isOutlineReachable;

    if (isSea) {
      if (isHighlighted) {
        fill = '#fde047';
        fillOpacity = 0.45;
      } else if (isFilledReachable) {
        ({ fill, fillOpacity } = litFill(inks.moveSea, isHovered));
      } else if (isHovered) {
        fill = inks.seaHover;
        fillOpacity = inks.seaHoverOpacity;
      } else {
        fill = theme.seaFill;
        fillOpacity = isPainted ? 0 : hasBgArt ? 0.28 : 1;
      }
    } else {
      if (isPainted) {
        fill =
          (owner &&
            (powerStyles[owner]?.washColor ?? powerMeta[owner]?.color)) ||
          theme.neutralHoverFill;
        fillOpacity = isHovered ? PAINTED_HOVER_OPACITY : 0;
      } else if (owner && powerMeta[owner]) {
        fill = powerMeta[owner].fillColor;
        const pStyle = powerStyles[owner];
        const baseOpacity = pStyle?.fillOpacity ?? theme.defaultFillOpacity;
        const hoverOpacity = pStyle?.hoverOpacity ?? theme.defaultHoverOpacity;
        fillOpacity = isHovered ? hoverOpacity : baseOpacity;
      } else {
        fill = isHovered ? theme.neutralHoverFill : theme.neutralFill;
        fillOpacity = hasBgArt ? (isHovered ? 0.55 : 0.15) : 1;
      }

      if (isHighlighted) {
        fill = '#facc15';
        fillOpacity = 0.58;
      } else if (changePatternId) {
        fill = `url(#${changePatternId})`;
        fillOpacity = isHovered ? 1 : 0.92;
      } else if (isFilledReachable) {
        ({ fill, fillOpacity } = litFill(
          isBlueReachable ? inks.convoy : inks.move,
          isHovered,
        ));
      }
    }
    // Hatching sits over the owner's plain tint only, never over a highlight or a past-turn stripe.
    const hatchId =
      !isSea &&
      owner &&
      powerStyles[owner]?.pattern &&
      fill === powerMeta[owner]?.fillColor
        ? powerHatchId(owner)
        : null;

    const allowedCoasts = allowedCoastsStr ? allowedCoastsStr.split(',') : [];
    const hasInteractiveStroke = isHighlighted || isReachable || hasWarning;
    const litInk = isBlueReachable
      ? inks.convoy
      : isSea
        ? inks.moveSea
        : inks.move;
    const strokeColor = isHighlighted
      ? '#eab308'
      : isOutlineReachable
        ? inks.farConvoy.color
        : isReachable
          ? litInk.line
          : hasWarning
            ? '#d97706'
            : useNativeBorders
              ? isSea
                ? (theme.seaBorderColor ?? '#4b6c80')
                : (theme.borderColor ?? '#2f2a24')
              : 'none';
    const strokeWidth =
      isOutlineReachable && !isHighlighted
        ? inks.farConvoy.width
        : hasInteractiveStroke
          ? (isReachable && !isHighlighted && litInk.lineWidth) || 3.5
          : useNativeBorders
            ? isSea
              ? (theme.seaBorderWidth ?? 1.0)
              : (theme.borderWidth ?? 1.2)
            : 0;
    const strokeDasharray =
      isBlueReachable || isOutlineReachable
        ? '6 3'
        : !hasInteractiveStroke && useNativeBorders && isSea
          ? (theme.seaBorderDasharray ?? '5 4')
          : undefined;

    const zeroArtBaseFill = !hasBgArt
      ? isSea
        ? theme.seaFill
        : owner && powerMeta[owner]
          ? '#ffffff'
          : theme.neutralFill
      : null;

    return (
      <g>
        {zeroArtBaseFill && (
          <path
            d={geom.path}
            fill={zeroArtBaseFill}
            fillOpacity={1}
            stroke="none"
            pointerEvents="none"
          />
        )}
        <path
          d={geom.path}
          fill={fill}
          fillOpacity={fillOpacity}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeDasharray={strokeDasharray}
          data-native-border={useNativeBorders ? 'true' : undefined}
          className={styles.provinceInteractivePath}
          data-move={
            isMoveIncompatible
              ? 'incompatible'
              : isMoveCompatible
                ? 'compatible'
                : undefined
          }
          style={
            isMoveIncompatible
              ? { cursor: 'not-allowed' }
              : isMoveCompatible
                ? { cursor: 'pointer' }
                : undefined
          }
          data-testid="province-path"
          data-province-id={geom.id}
          data-owner={owner ?? undefined}
          data-reachable-color={isReachable ? reachableColor : undefined}
          data-ownership-changed={changePatternId ? 'true' : undefined}
          onClick={() => onClickProvince(geom.id)}
          onPointerEnter={(e) => {
            if (e.pointerType !== 'touch') onHoverProvince(geom.id);
          }}
          onPointerLeave={(e) => {
            if (e.pointerType !== 'touch') onHoverProvince(null);
          }}
        />
        {hatchId && (
          <path
            d={geom.path}
            fill={`url(#${hatchId})`}
            stroke="none"
            pointerEvents="none"
            data-testid="province-hatch"
          />
        )}
        {geom.hitPath && (
          <path
            d={geom.hitPath}
            fill="transparent"
            stroke="none"
            className={styles.provinceInteractivePath}
            style={
              isMoveIncompatible
                ? { cursor: 'not-allowed' }
                : isMoveCompatible
                  ? { cursor: 'pointer' }
                  : undefined
            }
            data-testid="province-hit-path"
            data-province-id={geom.id}
            onClick={() => onClickProvince(geom.id)}
            onPointerEnter={(e) => {
              if (e.pointerType !== 'touch') onHoverProvince(geom.id);
            }}
            onPointerLeave={(e) => {
              if (e.pointerType !== 'touch') onHoverProvince(null);
            }}
          />
        )}

        {/* Split-coast interactive sub-polygons for Fleets */}
        {showFleetCoasts &&
          isReachable &&
          geom.coastPaths &&
          Object.entries(geom.coastPaths).map(([coastKey, cPath]) => {
            if (!allowedCoasts.includes(coastKey)) return null;
            return (
              <path
                key={`${geom.id}/${coastKey}`}
                d={cPath}
                fill={inks.move.hoverColor ?? inks.move.color}
                fillOpacity={0.42}
                stroke={inks.move.line}
                strokeWidth="3"
                className="coast-interactive-path"
                data-testid="province-coast-selector"
                data-province-id={geom.id}
                data-coast={coastKey}
                onClick={(e) => {
                  e.stopPropagation();
                  onClickProvince(geom.id, coastKey);
                }}
              />
            );
          })}
      </g>
    );
  },
);
