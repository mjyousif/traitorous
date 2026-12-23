import type React from 'react';
import {
  getPowerMeta,
  useMapPackById,
  useOptionalMapPack,
} from '../../map/mapPackStore';
import type { Power } from '../../types/diplomacy';
import { InlineSvg } from './InlineSvg';

export interface PowerFlagProps extends React.SVGProps<SVGSVGElement> {
  power: Power;
  mapId?: string;
  width?: number | string;
  height?: number | string;
  className?: string;
  title?: string;
}

/**
 * Renders a power's flag from the specified (or active) Map Pack's Art Layer, falling back to
 * a colored monogram crest when no custom flag asset is defined.
 */
export const PowerFlag: React.FC<PowerFlagProps> = ({
  power,
  mapId,
  width = 22,
  height = 15,
  className = '',
  title,
  style,
  ...rest
}) => {
  const activePack = useOptionalMapPack();
  const specificPack = useMapPackById(mapId);
  const pack = specificPack ?? activePack;
  const meta = pack?.powerMeta[power] ?? getPowerMeta(power, mapId);
  const flag = pack?.flags[power];
  const flagTitle = title || `Flag of ${meta?.name || power}`;
  const monogram = (meta?.shortName || power).slice(0, 3).toUpperCase();

  return (
    <svg
      viewBox="0 0 60 40"
      width={width}
      height={height}
      role="img"
      aria-label={flagTitle}
      data-testid={`power-flag-${power.toLowerCase()}`}
      className={`power-flag power-flag-${power.toLowerCase()} ${className}`.trim()}
      style={{
        display: 'inline-block',
        verticalAlign: 'middle',
        borderRadius: 2,
        overflow: 'hidden',
        boxShadow:
          '0 0 0 1px rgba(0, 0, 0, 0.35), 0 1px 2px rgba(0, 0, 0, 0.25)',
        flexShrink: 0,
        ...style,
      }}
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {flag?.kind === 'svg' ? (
        <InlineSvg markup={flag.svg} />
      ) : flag?.kind === 'image' ? (
        <image
          href={flag.url}
          width="60"
          height="40"
          preserveAspectRatio="xMidYMid slice"
        />
      ) : (
        <g>
          <rect
            width="60"
            height="40"
            fill={meta?.color ?? 'var(--text-dim)'}
          />
          <text
            x="30"
            y="26"
            textAnchor="middle"
            fontSize="16"
            fontWeight="700"
            fill="#ffffff"
          >
            {monogram}
          </text>
        </g>
      )}
    </svg>
  );
};
