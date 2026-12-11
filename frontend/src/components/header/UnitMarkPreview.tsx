import type { BoardPieceStyle, BoardUnitMark } from '../../utils/themePieces';
import { getPieceFrame, MapPiece } from '../MapPiece';
import styles from './DisplaySettings.module.css';

/** The sample powers, land and sea of the Board Appearance dropdown thumbnails. */
export const ARMY_COLOR = '#2f6e49';
export const FLEET_COLOR = '#a8382c';
export const PREVIEW_LAND = '#d8c9a3';
export const PREVIEW_SEA = '#9ec5d6';

/** A dropdown thumbnail: an army and a fleet with these marks, on pieces of `style`. */
export function UnitMarkPreview({
  mark,
  style,
}: {
  mark: BoardUnitMark;
  style: BoardPieceStyle;
}) {
  const frame = getPieceFrame(style);
  return (
    <svg
      className={styles.displayOptionPreview}
      viewBox="-70 -32 140 64"
      aria-hidden="true"
      data-unit-mark={mark}
    >
      <rect x="-70" y="-32" width="140" height="64" fill={PREVIEW_SEA} />
      <path d="M-70 -32H4L-4 0L6 32H-70Z" fill={PREVIEW_LAND} />
      <g transform="translate(-34, 0)">
        <MapPiece
          style={style}
          mark={mark}
          unitType="A"
          color={ARMY_COLOR}
          frame={frame}
        />
      </g>
      <g transform="translate(36, 0)">
        <MapPiece
          style={style}
          mark={mark}
          unitType="F"
          color={FLEET_COLOR}
          frame={frame}
        />
      </g>
    </svg>
  );
}
