import type React from 'react';
import { useMapPack } from '../../map/mapPackStore';
import type { Power } from '../../types/diplomacy';

export interface PowerFlagProps extends React.SVGProps<SVGSVGElement> {
  power: Power;
  width?: number | string;
  height?: number | string;
  className?: string;
  title?: string;
}

/**
 * Renders a power's flag from the active Map Pack's Art Layer (`art/flags/*.svg` or image URL),
 * falling back to a solid banner in the power's color when no custom flag asset is defined.
 */
export const PowerFlag: React.FC<PowerFlagProps> = ({
  power,
  width = 22,
  height = 15,
  className = '',
  title,
  style,
  ...rest
}) => {
  const { flags, powerMeta } = useMapPack();
  const meta = powerMeta[power];
  const flag = flags[power];
  const flagTitle = title || `Flag of ${meta?.name || power}`;
  const viewBox = flag?.kind === 'svg' ? flag.viewBox : '0 0 60 40';

  return (
    <svg
      viewBox={viewBox}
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
        <g dangerouslySetInnerHTML={{ __html: flag.svgInner }} />
      ) : flag?.kind === 'image' ? (
        <image
          href={flag.url}
          width="60"
          height="40"
          preserveAspectRatio="xMidYMid slice"
        />
      ) : (
        <rect width="60" height="40" fill={meta?.color ?? '#64748b'} />
      )}
    </svg>
  );
};
