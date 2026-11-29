import { LayoutList, Rows3, Volume2, VolumeX } from 'lucide-react';
import type { DisplayPrefsSaveState } from '../../hooks/useDisplayPrefs';
import {
  type DisplayPrefs,
  PIECE_STYLE_LABELS,
  PIECE_STYLES,
  type PieceStyle,
  UI_SPACING_LABELS,
  UI_SPACINGS,
  UNIT_MARK_LABELS,
  UNIT_MARKS,
  type UnitMark,
} from '../../utils/displayPrefs';
import {
  getPieceFrame,
  getPieceStyleSpec,
  MapPiece,
  makePiecePill,
  SupplyStar,
} from '../MapPiece';
import styles from './DisplaySettings.module.css';

const PREVIEW_COLOR = '#2f6e49';
const PREVIEW_LAND = '#c9c9a0';

const SAVE_MESSAGES: Record<DisplayPrefsSaveState, string> = {
  device: 'Saved on this device. Sign in to keep it across devices.',
  saving: 'Saving to your account…',
  account: 'Saved to your account.',
  failed: 'Couldn’t reach your account. Saved on this device.',
};

function PieceStylePreview({
  style,
  mark,
}: {
  style: PieceStyle;
  mark: UnitMark;
}) {
  const spec = getPieceStyleSpec(style);
  const pill = style === 'nameplate' ? makePiecePill('Rome', 11.5, 0) : null;
  const frame = getPieceFrame(style, 1, pill);
  const pieceX = style === 'flags' ? -10 : style === 'nameplate' ? 0 : -6;
  const pieceY = style === 'flags' ? 13 : style === 'nameplate' ? -5 : 0;
  const starPos =
    spec.starMode === 'carried-on-unit'
      ? null
      : spec.starMode === 'on-unit'
        ? { x: pieceX, y: pieceY }
        : style === 'classic'
          ? { x: 21, y: 9 }
          : style === 'nameplate'
            ? { x: 0, y: 12 }
            : { x: 19, y: 7 };

  return (
    <svg
      className={styles.displayOptionPreview}
      viewBox="-36 -22 72 44"
      aria-hidden="true"
    >
      <rect x="-36" y="-22" width="72" height="44" fill={PREVIEW_LAND} />
      {starPos && (
        <g transform={`translate(${starPos.x}, ${starPos.y})`}>
          <SupplyStar ownerColor={PREVIEW_COLOR} scale={spec.starScale} />
        </g>
      )}
      <g transform={`translate(${pieceX}, ${pieceY})`}>
        <MapPiece
          style={style}
          mark={mark}
          unitType="A"
          color={PREVIEW_COLOR}
          frame={frame}
          hasStar={spec.starMode === 'on-unit'}
          showStar={spec.starMode === 'carried-on-unit'}
          starOwnerColor={PREVIEW_COLOR}
        />
      </g>
    </svg>
  );
}

function UnitMarkPreview({ mark }: { mark: UnitMark }) {
  const frame = getPieceFrame('classic');
  return (
    <svg
      className={styles.displayOptionPreview}
      viewBox="-38 -22 76 44"
      aria-hidden="true"
    >
      <rect x="-38" y="-22" width="76" height="44" fill={PREVIEW_LAND} />
      <g transform="translate(-18, 0)">
        <MapPiece
          style="classic"
          mark={mark}
          unitType="A"
          color={PREVIEW_COLOR}
          frame={frame}
        />
      </g>
      <g transform="translate(18, 0)">
        <MapPiece
          style="classic"
          mark={mark}
          unitType="F"
          color={PREVIEW_COLOR}
          frame={frame}
        />
      </g>
    </svg>
  );
}

interface DisplaySettingsMenuProps {
  prefs: DisplayPrefs;
  saveState: DisplayPrefsSaveState;
  onChange: (change: Partial<DisplayPrefs>) => void;
}

/**
 * The Display Settings choices rendered inside the top bar `AccountDropdownMenu`.
 */
export function DisplaySettingsOptions({
  prefs,
  saveState,
  onChange,
}: DisplaySettingsMenuProps) {
  return (
    <>
      <h2 className={styles.displaySettingsTitle}>Display settings</h2>
      <p className={styles.displaySettingsNote}>
        These only change what you see.
      </p>

      <fieldset className={styles.displaySettingsGroup}>
        <legend>Spacing</legend>
        <div className={styles.displayMarkGrid}>
          {UI_SPACINGS.map((spacing) => (
            <label
              key={spacing}
              className={styles.displayOption}
              title={UI_SPACING_LABELS[spacing].description}
            >
              <input
                type="radio"
                name="display-ui-spacing"
                checked={prefs.uiSpacing === spacing}
                onChange={() => onChange({ uiSpacing: spacing })}
              />
              <span className={styles.displayOptionCard}>
                <span className={styles.displayOptionIcon} aria-hidden="true">
                  {spacing === 'compact' ? (
                    <Rows3 size={16} />
                  ) : (
                    <LayoutList size={16} />
                  )}
                </span>
                <span className={styles.displayOptionName}>
                  {UI_SPACING_LABELS[spacing].name}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className={styles.displaySettingsGroup}>
        <legend>Piece style</legend>
        {PIECE_STYLES.map((style) => (
          <label key={style} className={styles.displayOption}>
            <input
              type="radio"
              name="display-piece-style"
              checked={prefs.pieceStyle === style}
              onChange={() => onChange({ pieceStyle: style })}
            />
            <span className={styles.displayOptionCard}>
              <PieceStylePreview style={style} mark={prefs.unitMark} />
              <span className={styles.displayOptionText}>
                <span className={styles.displayOptionName}>
                  {PIECE_STYLE_LABELS[style].name}
                </span>
                <span className={styles.displayOptionDescription}>
                  {PIECE_STYLE_LABELS[style].description}
                </span>
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      <fieldset className={styles.displaySettingsGroup}>
        <legend>Army and fleet marks</legend>
        <div className={styles.displayMarkGrid}>
          {UNIT_MARKS.map((mark) => (
            <label key={mark} className={styles.displayOption}>
              <input
                type="radio"
                name="display-unit-mark"
                checked={prefs.unitMark === mark}
                onChange={() => onChange({ unitMark: mark })}
              />
              <span className={styles.displayOptionCard} data-stacked="true">
                <UnitMarkPreview mark={mark} />
                <span className={styles.displayOptionName}>
                  {UNIT_MARK_LABELS[mark]}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className={styles.displaySettingsGroup}>
        <legend>Notifications</legend>
        <label className={styles.displayOption}>
          <input
            type="checkbox"
            checked={prefs.soundNotifications}
            onChange={(event) =>
              onChange({ soundNotifications: event.target.checked })
            }
          />
          <span className={styles.displayOptionCard}>
            <span className={styles.displayOptionIcon} aria-hidden="true">
              {prefs.soundNotifications ? (
                <Volume2 size={18} />
              ) : (
                <VolumeX size={18} />
              )}
            </span>
            <span className={styles.displayOptionText}>
              <span className={styles.displayOptionName}>
                Turn &amp; vote chime
              </span>
              <span className={styles.displayOptionDescription}>
                Play an audio chime when a turn or vote needs your attention in
                a background tab.
              </span>
            </span>
          </span>
        </label>
      </fieldset>

      <p className={styles.displaySettingsStatus} role="status">
        {SAVE_MESSAGES[saveState]}
      </p>
    </>
  );
}
