import { useState } from 'react';
import {
  type DisplayPrefs,
  THEME_LABELS,
  THEME_UNIT_MARKS,
  type ThemeUnitMark,
  UNIT_MARK_LABELS,
} from '../../utils/displayPrefs';
import type { ThemePiece } from '../../utils/themePieces';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../ui/IconSelectDropdown';
import styles from './DisplaySettings.module.css';
import { PiecePreviewCard } from './PiecePreviewCard';
import { UnitMarkPreview } from './UnitMarkPreview';

const THEME_PIECE_NAMES: Record<ThemePiece, string> = {
  kriegsspiel: 'Kriegsspiel blocks',
  bubble: 'Soap bubbles',
};

/** The marks each theme's pieces come with, named in the marks list. */
const THEME_MARK_NAMES: Record<ThemePiece, string> = {
  kriegsspiel: 'Field gun and dreadnought',
  bubble: 'Palm tree and dolphin',
};

/**
 * The pieces part of Board Appearance while a theme brings its own (1901, Frutiger Aero): the
 * theme's pieces are fixed, but the player may put their own army and fleet marks on them.
 */
export function ThemePiecesSettings({
  piece,
  prefs,
  onChange,
  dropdownClassNames,
}: {
  piece: ThemePiece;
  prefs: DisplayPrefs;
  onChange: (change: Partial<DisplayPrefs>) => void;
  dropdownClassNames: { trigger: string };
}) {
  // The marks under the pointer or keyboard focus in the open list, previewed before chosen.
  const [hoveredMark, setHoveredMark] = useState<ThemeUnitMark | null>(null);
  const shown = hoveredMark ?? prefs.themeUnitMark;
  const boardMark = (mark: ThemeUnitMark) => (mark === 'theme' ? piece : mark);

  const options: IconSelectOption<ThemeUnitMark>[] = THEME_UNIT_MARKS.map(
    (mark) => ({
      value: mark,
      label:
        mark === 'theme' ? THEME_MARK_NAMES[piece] : UNIT_MARK_LABELS[mark],
      icon: (
        <span className={styles.dropdownPreviewWrap}>
          <UnitMarkPreview mark={boardMark(mark)} style={piece} />
        </span>
      ),
      testId: `display-theme-unit-mark-${mark}`,
    }),
  );

  return (
    <>
      <PiecePreviewCard
        className={styles.piecesPreview}
        style={piece}
        mark={boardMark(shown)}
        names={prefs.territoryNames}
        scale={prefs.unitSize / 100}
        label={`${THEME_PIECE_NAMES[piece]} preview`}
      />
      <fieldset
        className={styles.displaySettingsGroup}
        data-testid="display-theme-pieces"
      >
        <legend>Pieces</legend>
        <span className={styles.displayOptionText}>
          <span className={styles.displayOptionName}>
            {THEME_PIECE_NAMES[piece]}
          </span>
          <span className={styles.displayOptionDescription}>
            The {THEME_LABELS[prefs.theme].name} theme brings its own pieces.
            Switch to the Default theme to pick a piece style.
          </span>
        </span>
      </fieldset>
      <fieldset className={styles.displaySettingsGroup}>
        <legend>Army and fleet marks</legend>
        <div className={styles.dropdownField}>
          <IconSelectDropdown
            testId="display-theme-unit-mark-select"
            ariaLabel="Army and fleet marks"
            value={prefs.themeUnitMark}
            options={options}
            classNames={dropdownClassNames}
            onHoverOption={setHoveredMark}
            onChange={(next) => {
              if (next) onChange({ themeUnitMark: next });
            }}
          />
        </div>
      </fieldset>
    </>
  );
}
