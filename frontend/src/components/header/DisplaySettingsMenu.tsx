import {
  ArrowDownLeft,
  ArrowDownRight,
  ArrowUpLeft,
  ArrowUpRight,
  LayoutList,
  Rows3,
} from 'lucide-react';
import {
  CAMERA_POSITION_LABELS,
  CAMERA_POSITIONS,
  type CameraPosition,
  type DisplayPrefs,
  ORDER_BUTTON_LABELS,
  ORDER_BUTTONS,
  PIECE_STYLE_LABELS,
  PIECE_STYLES,
  type PieceStyle,
  STANDINGS_SORT_LABELS,
  STANDINGS_SORTS,
  TERRITORY_NAME_LABELS,
  TERRITORY_NAMES,
  THEME_LABELS,
  UI_SPACING_LABELS,
  type UiSpacing,
  UNIT_MARK_LABELS,
  UNIT_MARKS,
  type UnitMark,
} from '../../utils/displayPrefs';
import {
  type BoardPieceStyle,
  type BoardUnitMark,
  isThemePiece,
  themePieceFor,
} from '../../utils/themePieces';
import {
  getPieceFrame,
  getPieceStyleSpec,
  MapPiece,
  makePiecePill,
  SupplyStar,
} from '../MapPiece';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../ui/IconSelectDropdown';
import styles from './DisplaySettings.module.css';
import { SoundSettingsSection } from './SoundSettingsSection';
import { ThemeSettingsSection } from './ThemeSettingsSection';

const PREVIEW_COLOR = '#2f6e49';
const PREVIEW_LAND = '#c9c9a0';

function PieceStylePreview({
  style,
  mark,
}: {
  style: PieceStyle;
  mark: UnitMark;
}) {
  const spec = getPieceStyleSpec(style);
  const pill =
    style === 'nameplate' ? makePiecePill('Rome', 12, 0, true) : null;
  const frame = getPieceFrame(style, 1, pill);
  const pieceX = style === 'flags' ? -10 : style === 'nameplate' ? 0 : -6;
  const pieceY = style === 'flags' ? 17 : 0;
  const starPos = spec.pieceCarriesStar
    ? null
    : spec.starAnchor === 'unit'
      ? { x: pieceX, y: pieceY }
      : style === 'classic'
        ? { x: 21, y: 9 }
        : { x: 19, y: 7 };

  return (
    <svg
      className={styles.displayOptionPreview}
      viewBox="-44 -30 88 60"
      aria-hidden="true"
    >
      <rect x="-44" y="-30" width="88" height="60" fill={PREVIEW_LAND} />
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
          hasStar={spec.starAnchor === 'unit' && !spec.pieceCarriesStar}
          showStar={spec.pieceCarriesStar}
          starOwnerColor={PREVIEW_COLOR}
        />
      </g>
    </svg>
  );
}

/** An army and a fleet with these marks, on a classic token or on a theme's own pieces. */
function UnitMarkPreview({ mark }: { mark: BoardUnitMark }) {
  const style: BoardPieceStyle = isThemePiece(mark) ? mark : 'classic';
  const frame = getPieceFrame(style);
  return (
    <svg
      className={styles.displayOptionPreview}
      viewBox="-38 -22 76 44"
      aria-hidden="true"
    >
      <rect x="-38" y="-22" width="76" height="44" fill={PREVIEW_LAND} />
      <g transform="translate(-18, 0)">
        <MapPiece
          style={style}
          mark={mark}
          unitType="A"
          color={PREVIEW_COLOR}
          frame={frame}
        />
      </g>
      <g transform="translate(18, 0)">
        <MapPiece
          style={style}
          mark={mark}
          unitType="F"
          color={PREVIEW_COLOR}
          frame={frame}
        />
      </g>
    </svg>
  );
}

export type DisplaySettingsCategory = 'interface' | 'board' | 'notifications';

interface DisplaySettingsOptionsProps {
  prefs: DisplayPrefs;
  onChange: (change: Partial<DisplayPrefs>) => void;
  category: DisplaySettingsCategory;
}

const SPACING_ORDER: readonly UiSpacing[] = ['normal', 'compact'];

function ZoomCornerIcon({ pos }: { pos: Exclude<CameraPosition, 'hidden'> }) {
  if (pos === 'top-left') return <ArrowUpLeft size={14} />;
  if (pos === 'top-right') return <ArrowUpRight size={14} />;
  if (pos === 'bottom-left') return <ArrowDownLeft size={14} />;
  return <ArrowDownRight size={14} />;
}

/**
 * Symbols or letters on the one-line order rows. Those rows exist only in Compact spacing, so the
 * choice is drawn under the Compact option and only while it is selected.
 */
function OrderButtonsChoice({
  prefs,
  onChange,
}: Pick<DisplaySettingsOptionsProps, 'prefs' | 'onChange'>) {
  return (
    <div
      className={styles.nestedOptions}
      role="radiogroup"
      aria-label="Compact order buttons"
      data-testid="display-order-buttons"
    >
      <span className={styles.nestedOptionsLabel}>Order buttons</span>
      {ORDER_BUTTONS.map((mode) => (
        <label key={mode} className={styles.nativeControlRow}>
          <input
            type="radio"
            name="display-order-buttons"
            className={styles.nativeControlInput}
            checked={prefs.orderButtons === mode}
            onChange={() => onChange({ orderButtons: mode })}
            data-testid={`display-order-buttons-${mode}`}
          />
          <span className={styles.displayOptionText}>
            <span className={styles.displayOptionName}>
              {ORDER_BUTTON_LABELS[mode].name}
            </span>
            <span className={styles.displayOptionDescription}>
              {ORDER_BUTTON_LABELS[mode].description}
            </span>
          </span>
        </label>
      ))}
    </div>
  );
}

const THEME_PIECE_NAMES = {
  kriegsspiel: 'Kriegsspiel blocks',
  bubble: 'Soap bubbles',
} as const;

/**
 * The Display Settings choices for the selected category, rendered inside `DisplaySettingsModal`.
 */
export function DisplaySettingsOptions({
  prefs,
  onChange,
  category,
}: DisplaySettingsOptionsProps) {
  const showZoomControls = prefs.cameraPosition !== 'hidden';

  if (category === 'notifications') {
    return (
      <div key="notifications" className={styles.categoryPane}>
        <SoundSettingsSection prefs={prefs} onChange={onChange} />
      </div>
    );
  }

  if (category === 'board') {
    // 1901 and Aero bring their own pieces, so the piece style and marks wait for Default.
    const themePiece = themePieceFor(prefs.theme);
    const pieceStyleOptions: IconSelectOption<PieceStyle>[] = PIECE_STYLES.map(
      (style) => ({
        value: style,
        label: PIECE_STYLE_LABELS[style].name,
        icon: (
          <span className={styles.dropdownPreviewWrap}>
            <PieceStylePreview style={style} mark={prefs.unitMark} />
          </span>
        ),
        testId: `display-piece-style-${style}`,
      }),
    );

    const unitMarkOptions: IconSelectOption<UnitMark>[] = UNIT_MARKS.map(
      (mark) => ({
        value: mark,
        label: UNIT_MARK_LABELS[mark],
        icon: (
          <span className={styles.dropdownPreviewWrap}>
            <UnitMarkPreview mark={mark} />
          </span>
        ),
        testId: `display-unit-mark-${mark}`,
      }),
    );

    return (
      <div key="board" className={styles.categoryPane}>
        <ThemeSettingsSection prefs={prefs} onChange={onChange} />

        {themePiece ? (
          <fieldset
            className={styles.displaySettingsGroup}
            data-testid="display-theme-pieces"
          >
            <legend>Pieces</legend>
            <div className={styles.nativeControlRow}>
              <UnitMarkPreview mark={themePiece} />
              <span className={styles.displayOptionText}>
                <span className={styles.displayOptionName}>
                  {THEME_PIECE_NAMES[themePiece]}
                </span>
                <span className={styles.displayOptionDescription}>
                  The {THEME_LABELS[prefs.theme].name} theme brings its own
                  pieces. Switch to the Default theme to pick a piece style and
                  marks.
                </span>
              </span>
            </div>
          </fieldset>
        ) : (
          <>
            <fieldset className={styles.displaySettingsGroup}>
              <legend>Piece style</legend>
              <div className={styles.dropdownField}>
                <IconSelectDropdown
                  testId="display-piece-style-select"
                  ariaLabel="Piece style"
                  value={prefs.pieceStyle}
                  options={pieceStyleOptions}
                  onChange={(next) => {
                    if (next) onChange({ pieceStyle: next });
                  }}
                />
              </div>
            </fieldset>

            <fieldset className={styles.displaySettingsGroup}>
              <legend>Army and fleet marks</legend>
              <div className={styles.dropdownField}>
                <IconSelectDropdown
                  testId="display-unit-mark-select"
                  ariaLabel="Army and fleet marks"
                  value={prefs.unitMark}
                  options={unitMarkOptions}
                  onChange={(next) => {
                    if (next) onChange({ unitMark: next });
                  }}
                />
              </div>
            </fieldset>
          </>
        )}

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

  const zoomOptions: IconSelectOption<Exclude<CameraPosition, 'hidden'>>[] =
    CAMERA_POSITIONS.filter(
      (pos): pos is Exclude<CameraPosition, 'hidden'> => pos !== 'hidden',
    ).map((pos) => ({
      value: pos,
      label: CAMERA_POSITION_LABELS[pos].name,
      icon: (
        <span className={styles.compactOptionIcon} aria-hidden="true">
          <ZoomCornerIcon pos={pos} />
        </span>
      ),
      testId: `display-camera-position-${pos}`,
    }));

  const activeZoom =
    prefs.cameraPosition === 'hidden' ? 'top-left' : prefs.cameraPosition;

  return (
    <div key="interface" className={styles.categoryPane}>
      <fieldset className={styles.displaySettingsGroup}>
        <legend>Spacing</legend>
        <div className={styles.nativeControlList}>
          {SPACING_ORDER.map((spacing) => (
            <div key={spacing}>
              <label className={styles.nativeControlRow} data-center="true">
                <input
                  type="radio"
                  name="display-ui-spacing"
                  className={styles.nativeControlInput}
                  checked={prefs.uiSpacing === spacing}
                  onChange={() => onChange({ uiSpacing: spacing })}
                />
                <span className={styles.compactOptionIcon} aria-hidden="true">
                  {spacing === 'compact' ? (
                    <Rows3 size={14} />
                  ) : (
                    <LayoutList size={14} />
                  )}
                </span>
                <span className={styles.displayOptionName}>
                  {UI_SPACING_LABELS[spacing].name}
                </span>
              </label>
              {spacing === 'compact' && prefs.uiSpacing === 'compact' && (
                <OrderButtonsChoice prefs={prefs} onChange={onChange} />
              )}
            </div>
          ))}
        </div>
      </fieldset>

      <fieldset className={styles.displaySettingsGroup}>
        <legend>Zoom controls</legend>
        <label className={styles.nativeControlRow}>
          <input
            type="checkbox"
            className={styles.nativeControlInput}
            checked={showZoomControls}
            onChange={(event) =>
              onChange({
                cameraPosition: event.target.checked ? 'top-left' : 'hidden',
              })
            }
          />
          <span className={styles.displayOptionText}>
            <span className={styles.displayOptionName}>Show zoom controls</span>
          </span>
        </label>

        {showZoomControls && (
          <div className={styles.zoomDropdownWrap}>
            <IconSelectDropdown
              testId="display-camera-position-select"
              ariaLabel="Zoom controls placement"
              value={activeZoom}
              options={zoomOptions}
              onChange={(next) => {
                if (next) onChange({ cameraPosition: next });
              }}
            />
          </div>
        )}
      </fieldset>

      <fieldset className={styles.displaySettingsGroup}>
        <legend>Standings order</legend>
        <div className={styles.nativeControlList}>
          {STANDINGS_SORTS.map((mode) => (
            <label key={mode} className={styles.nativeControlRow}>
              <input
                type="radio"
                name="display-standings-sort"
                className={styles.nativeControlInput}
                checked={prefs.standingsSort === mode}
                onChange={() => onChange({ standingsSort: mode })}
              />
              <span className={styles.displayOptionText}>
                <span className={styles.displayOptionName}>
                  {STANDINGS_SORT_LABELS[mode].name}
                </span>
                <span className={styles.displayOptionDescription}>
                  {STANDINGS_SORT_LABELS[mode].description}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
