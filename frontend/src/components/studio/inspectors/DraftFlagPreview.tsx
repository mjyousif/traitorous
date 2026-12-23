import type { LoadedFlagAsset } from '../../../types/mapPack';
import { InlineSvg } from '../../ui/InlineSvg';

export function DraftFlagPreview({
  flag,
  color,
  shortName,
}: {
  flag: LoadedFlagAsset | undefined;
  color: string;
  shortName: string;
}) {
  return (
    <svg
      viewBox="0 0 60 40"
      width={22}
      height={15}
      style={{
        display: 'inline-block',
        borderRadius: 2,
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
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
          <rect width="60" height="40" fill={color} />
          <text
            x="30"
            y="26"
            textAnchor="middle"
            fontSize="16"
            fontWeight="700"
            fill="#ffffff"
          >
            {shortName.slice(0, 3).toUpperCase()}
          </text>
        </g>
      )}
    </svg>
  );
}
