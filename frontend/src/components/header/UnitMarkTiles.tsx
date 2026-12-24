import type { ReactNode } from 'react';
import type { Theme } from '../../utils/displayPrefs';
import type { BoardPieceStyle, BoardUnitMark } from '../../utils/themePieces';
import styles from './DisplaySettings.module.css';
import { UnitMarkPreview } from './UnitMarkPreview';

export interface PictureOptionTile<T extends string> {
  value: T;
  label: string;
  preview: ReactNode;
  /** Optional `data-theme` scope so the card always renders in its own theme palette. */
  cardTheme?: Theme;
}

export interface UnitMarkTile<T extends string> {
  value: T;
  label: string;
  /** The mark drawn on the tile's army and fleet. */
  mark: BoardUnitMark;
}

/**
 * Shared picture-tile radio group used by both Army and fleet marks and Theme.
 * Every choice is visible with a clean outline for the selected card (no radio dots).
 */
export function PictureOptionTiles<T extends string>({
  name,
  value,
  tiles,
  testIdPrefix,
  onChange,
}: {
  name: string;
  value: T;
  tiles: PictureOptionTile<T>[];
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
          <span
            className={styles.displayOptionCard}
            data-theme={tile.cardTheme}
            data-theme-tile={tile.cardTheme ? 'true' : undefined}
          >
            {tile.preview}
            <span
              className={
                tile.cardTheme ? styles.themeTileName : styles.displayOptionName
              }
            >
              {tile.label}
            </span>
          </span>
        </label>
      ))}
    </div>
  );
}

/**
 * The Army and fleet marks of Board Appearance as a radio group of picture tiles.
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
    <PictureOptionTiles
      name={name}
      value={value}
      testIdPrefix={testIdPrefix}
      onChange={onChange}
      tiles={tiles.map((tile) => ({
        value: tile.value,
        label: tile.label,
        preview: <UnitMarkPreview mark={tile.mark} style={pieceStyle} />,
      }))}
    />
  );
}
