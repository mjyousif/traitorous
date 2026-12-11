import { useState } from 'react';
import {
  type DisplayPrefs,
  TERRITORY_NAME_LABELS,
  TERRITORY_NAMES,
  UNIT_MARK_LABELS,
  UNIT_MARKS,
  type UnitMark,
} from '../../utils/displayPrefs';
import { themePieceFor } from '../../utils/themePieces';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../ui/IconSelectDropdown';
import styles from './DisplaySettings.module.css';
import { PiecePreviewCard } from './PiecePreviewCard';
import { ThemePiecesSettings } from './ThemePiecesSettings';
import { ThemeSettingsSection } from './ThemeSettingsSection';
import { UnitMarkPreview } from './UnitMarkPreview';
import { UnitSizeSlider } from './UnitSizeSlider';

/** The chosen option's thumbnail is smaller in the closed control than in the open list. */
const PREVIEW_SELECT = { trigger: styles.previewSelectTrigger };

/**
 * The Board Appearance pane: theme, piece marks with a live preview of the hovered or
 * chosen option, unit size, and territory names.
 */
export function BoardAppearanceSettings({
  prefs,
  onChange,
}: {
  prefs: DisplayPrefs;
  onChange: (change: Partial<DisplayPrefs>) => void;
}) {
  // The option under the pointer or keyboard focus in the open dropdown, previewed before it is chosen.
  const [hoveredMark, setHoveredMark] = useState<UnitMark | null>(null);
  const previewMark = hoveredMark ?? prefs.unitMark;
  // 1901 and Aero bring their own pieces and marks; Default uses the player's marks.
  const themePiece = themePieceFor(prefs.theme);

  const unitMarkOptions: IconSelectOption<UnitMark>[] = UNIT_MARKS.map(
    (mark) => ({
      value: mark,
      label: UNIT_MARK_LABELS[mark],
      icon: (
        <span className={styles.dropdownPreviewWrap}>
          <UnitMarkPreview mark={mark} style="compact" />
        </span>
      ),
      testId: `display-unit-mark-${mark}`,
    }),
  );

  return (
    <div className={styles.categoryPane}>
      <ThemeSettingsSection prefs={prefs} onChange={onChange} />

      {/* Beside the marks dropdown, so an open list never covers it (stacked on phones). */}
      <div className={styles.piecesLayout}>
        {themePiece ? (
          <ThemePiecesSettings
            piece={themePiece}
            prefs={prefs}
            onChange={onChange}
            dropdownClassNames={PREVIEW_SELECT}
          />
        ) : (
          <>
            <PiecePreviewCard
              className={styles.piecesPreview}
              style="compact"
              mark={previewMark}
              names={prefs.territoryNames}
              scale={prefs.unitSize / 100}
            />

            <fieldset className={styles.displaySettingsGroup}>
              <legend>Army and fleet marks</legend>
              <div className={styles.dropdownField}>
                <IconSelectDropdown
                  testId="display-unit-mark-select"
                  ariaLabel="Army and fleet marks"
                  value={prefs.unitMark}
                  options={unitMarkOptions}
                  classNames={PREVIEW_SELECT}
                  onHoverOption={setHoveredMark}
                  onChange={(next) => {
                    if (next) onChange({ unitMark: next });
                  }}
                />
              </div>
            </fieldset>
          </>
        )}
      </div>

      <UnitSizeSlider
        value={prefs.unitSize}
        onChange={(unitSize) => onChange({ unitSize })}
      />

      <fieldset className={styles.displaySettingsGroup}>
        <legend>Territory names</legend>
        <div className={styles.nativeControlList}>
          {TERRITORY_NAMES.map((mode) => (
            <label key={mode} className={styles.nativeControlRow}>
              <input
                type="radio"
                name="display-territory-names"
                className={styles.nativeControlInput}
                checked={prefs.territoryNames === mode}
                onChange={() => onChange({ territoryNames: mode })}
              />
              <span className={styles.displayOptionText}>
                <span className={styles.displayOptionName}>
                  {TERRITORY_NAME_LABELS[mode].name}
                </span>
                <span className={styles.displayOptionDescription}>
                  {TERRITORY_NAME_LABELS[mode].description}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
