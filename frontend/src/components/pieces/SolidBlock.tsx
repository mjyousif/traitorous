import type { ReactNode } from 'react';
import { mixHex } from '../../utils/mixHex';
import { BLOCK_DEPTH, BLOCK_PATHS, FACE_Y } from './blockShape';
import { OWN_RIM } from './marks';
import type { PieceUnitType } from './pieceFrame';
import {
  BlockLightGradient,
  BlockSideGradient,
  BrassGradient,
  usePieceGradientId,
} from './pieceGradients';

const SHADE = '#140a03';
const LAMPLIGHT = '#ffeccb';
const SHADOW_OPACITY = [0.08, 0.12, 0.17, 0.24];

/**
 * A wooden block lying on the map, lit from the upper left like the land: its painted face, the
 * side toward the player, and a soft shadow. No filters, so it costs nothing while zooming.
 */
export function SolidBlock({
  unitType,
  paint,
  frame,
  inlay,
  shadow = true,
  children,
}: {
  unitType: PieceUnitType;
  /** The colour of the face. The side is a darker shade of it. */
  paint: string;
  /** A band around the face, brass when it is the player's own colour; null leaves it plain. */
  frame: string | null;
  /** The colour of the fine line inside the face's edge. */
  inlay: string;
  shadow?: boolean;
  /** What is on the face, drawn around the face's middle. */
  children: ReactNode;
}) {
  const id = usePieceGradientId();
  const { face, whole, inlay: line, shadow: rings } = BLOCK_PATHS[unitType];
  return (
    <>
      <defs>
        <BlockLightGradient id={`${id}-light`} />
        <BlockSideGradient
          id={`${id}-side`}
          from={mixHex(paint, SHADE, 0.38)}
          to={mixHex(paint, SHADE, 0.7)}
        />
        {frame === OWN_RIM && <BrassGradient id={`${id}-brass`} />}
      </defs>
      {shadow &&
        rings.map((ring, i) => (
          <path
            key={ring}
            d={ring}
            transform="translate(2.4, 3.2)"
            fill={SHADE}
            fillOpacity={SHADOW_OPACITY[i]}
          />
        ))}
      <path
        d={whole}
        fill={`url(#${id}-side)`}
        stroke={SHADE}
        strokeWidth="1"
        strokeLinejoin="round"
      />
      {unitType === 'F' && (
        // The bow turns away from the light.
        <path
          d={`M14 7.5L23 ${FACE_Y}v${BLOCK_DEPTH}L14 12.5Z`}
          fill={SHADE}
          fillOpacity="0.25"
        />
      )}
      <path d={face} fill={paint} />
      <path
        d={face}
        fill={`url(#${id}-light)`}
        stroke={mixHex(paint, LAMPLIGHT, 0.42)}
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      {frame ? (
        <>
          <path
            d={face}
            fill="none"
            stroke="#2a1804"
            strokeWidth="3.4"
            strokeLinejoin="round"
          />
          <path
            d={face}
            fill="none"
            stroke={frame === OWN_RIM ? `url(#${id}-brass)` : frame}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <path
          d={line}
          fill="none"
          stroke={inlay}
          strokeOpacity="0.45"
          strokeWidth="0.7"
        />
      )}
      <g transform={`translate(0, ${FACE_Y})`}>{children}</g>
    </>
  );
}
