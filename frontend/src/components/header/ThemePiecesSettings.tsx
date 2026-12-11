import {
  type DisplayPrefs,
  THEME_LABELS,
  THEME_UNIT_MARKS,
  type ThemeUnitMark,
  UNIT_MARK_LABELS,
} from '../../utils/displayPrefs';
import type { ThemePiece } from '../../utils/themePieces';
import styles from './DisplaySettings.module.css';
import { PiecePreviewCard } from './PiecePreviewCard';
import { type UnitMarkTile, UnitMarkTiles } from './UnitMarkTiles';

const THEME_PIECE_NAMES: Record<ThemePiece, string> = {
  kriegsspiel: 'Kriegsspiel blocks',
  bubble: 'Soap bubbles',
};

/** The same pieces mid-sentence, in the note above the marks. */
const THEME_PIECE_PHRASES: Record<ThemePiece, string> = {
  kriegsspiel: 'Kriegsspiel blocks',
  bubble: 'soap bubbles',
};

/** The marks each theme's pieces come with, named on the first tile. */
const THEME_MARK_NAMES: Record<ThemePiece, string> = {
  kriegsspiel: 'Field gun and dreadnought',
  bubble: 'Palm tree and dolphin',
};

/**
 * The Army and fleet marks group of Board Appearance while a theme brings its own pieces (1901,
 * Frutiger Aero): the theme's pieces are fixed, but the player may put their own marks on them.
 * Rendered inside the group's fieldset, under its heading.
 */
export function ThemePiecesSettings({
  piece,
  prefs,
  onChange,
}: {
  piece: ThemePiece;
  prefs: DisplayPrefs;
  onChange: (change: Partial<DisplayPrefs>) => void;
}) {
  const boardMark = (mark: ThemeUnitMark) => (mark === 'theme' ? piece : mark);
  const tiles: UnitMarkTile<ThemeUnitMark>[] = THEME_UNIT_MARKS.map((mark) => ({
    value: mark,
    label: mark === 'theme' ? THEME_MARK_NAMES[piece] : UNIT_MARK_LABELS[mark],
    mark: boardMark(mark),
  }));

  return (
    <>
      <span
        className={styles.displayOptionDescription}
        data-testid="display-theme-pieces"
      >
        The {THEME_LABELS[prefs.theme].name} theme draws{' '}
        {THEME_PIECE_PHRASES[piece]}. Pick the marks they carry.
      </span>
      <div className={styles.piecesLayout}>
        <PiecePreviewCard
          className={styles.piecesPreview}
          style={piece}
          mark={boardMark(prefs.themeUnitMark)}
          names={prefs.territoryNames}
          scale={prefs.unitSize / 100}
          label={`${THEME_PIECE_NAMES[piece]} preview`}
        />
        <UnitMarkTiles
          name="display-theme-unit-mark"
          value={prefs.themeUnitMark}
          tiles={tiles}
          pieceStyle={piece}
          testIdPrefix="display-theme-unit-mark"
          onChange={(themeUnitMark) => onChange({ themeUnitMark })}
        />
      </div>
    </>
  );
}
