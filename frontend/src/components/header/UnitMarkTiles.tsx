import type { BoardPieceStyle, BoardUnitMark } from '../../utils/themePieces';
import styles from './DisplaySettings.module.css';
import { UnitMarkPreview } from './UnitMarkPreview';

export interface UnitMarkTile<T extends string> {
  value: T;
  label: string;
  /** The mark drawn on the tile's army and fleet. */
  mark: BoardUnitMark;
}

/**
 * The Army and fleet marks of Board Appearance as a radio group of picture tiles. Every choice is
 * on show, so picking one is a single click and nothing floats over the rest of the pane.
 */
export function UnitMarkTiles<T extends string>({
  name,
  value,
  tiles,
  pieceStyle,
  testIdPrefix,
  onChange,
}: {
  name: string;
  value: T;
  tiles: UnitMarkTile<T>[];
  pieceStyle: BoardPieceStyle;
  testIdPrefix: string;
  onChange: (next: T) => void;
}) {
  return (
    <div className={styles.unitMarkTiles}>
      {tiles.map((tile) => (
        <label key={tile.value} className={styles.displayOption}>
          <input
            type="radio"
            name={name}
            checked={value === tile.value}
            onChange={() => onChange(tile.value)}
            data-testid={`${testIdPrefix}-${tile.value}`}
          />
          <span className={styles.displayOptionCard}>
            <UnitMarkPreview mark={tile.mark} style={pieceStyle} />
            <span className={styles.displayOptionName}>{tile.label}</span>
          </span>
        </label>
      ))}
    </div>
  );
}
