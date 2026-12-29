import type { ScrollAction } from './wheelIntent';
/**
 * Display preferences. They change only what is drawn in this browser, so they never touch game
 * state or the backend, and they are kept in this browser only (`localStorage`), shared by whoever
 * uses it.
 *
 * The player can edit `localStorage`, so everything read back goes through `sanitizeDisplayPrefs`
 * before it reaches the map.
 */

export const PIECE_STYLES = ['compact'] as const;
export type PieceStyle = (typeof PIECE_STYLES)[number];

export const UNIT_MARKS = ['icons', 'vehicles', 'letters'] as const;
export type UnitMark = (typeof UNIT_MARKS)[number];

/** The marks on a theme's own pieces (`themePieces.ts`): the theme's own, or one the player picks. */
export const THEME_UNIT_MARKS = ['theme', ...UNIT_MARKS] as const;
export type ThemeUnitMark = (typeof THEME_UNIT_MARKS)[number];

export const UI_SPACINGS = ['compact', 'normal'] as const;
export type UiSpacing = (typeof UI_SPACINGS)[number];

export const TERRITORY_NAMES = ['full', 'abbreviated'] as const;
export type TerritoryNames = (typeof TERRITORY_NAMES)[number];

export const ORDER_BUTTONS = ['symbols', 'letters'] as const;
export type OrderButtons = (typeof ORDER_BUTTONS)[number];
export const STANDINGS_SORTS = ['score', 'default'] as const;
export type StandingsSort = (typeof STANDINGS_SORTS)[number];

/** What a two-finger scroll does on the map (`utils/wheelIntent.ts`). A pinch always zooms. */
export const SCROLL_ACTIONS = ['auto', 'zoom', 'pan'] as const;
export type { ScrollAction } from './wheelIntent';

export const CAMERA_POSITIONS = [
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
  'hidden',
] as const;
export type CameraPosition = (typeof CAMERA_POSITIONS)[number];

/** How big unit pieces are drawn on the map, as a percentage of their style's own size. */
export const UNIT_SIZE = { min: 75, max: 200, step: 5 } as const;

/**
 * Theme packages. Each is one stylesheet in `styles/` (`theme-<id>.css`) that sets the design
 * tokens under `[data-theme='<id>']`; the app writes the choice on `<html>`.
 */
export const THEMES = ['1901', 'slate', 'aero'] as const;
export type Theme = (typeof THEMES)[number];

/** The match events that can play a sound, each with its own switch. */
export const SOUND_EVENTS = [
  'dm',
  'public',
  'anon',
  'turn',
  'vote',
  'admin',
] as const;
export type SoundEvent = (typeof SOUND_EVENTS)[number];
export type SoundEventPrefs = Record<SoundEvent, boolean>;

/** Whether sounds play always (the default), or only while the tab is in the background. */
export const SOUND_WHENS = ['always', 'background'] as const;
export type SoundWhen = (typeof SOUND_WHENS)[number];

export interface DisplayPrefs {
  /** The theme package that styles the app around the map. It never changes the map's look. */
  theme: Theme;
  /**
   * The map look the player picked, by its id in the map's manifest, or null until they pick
   * one. A map is drawn in its own default look for null, or when it lacks the look picked.
   */
  mapLook: string | null;
  pieceStyle: PieceStyle;
  unitMark: UnitMark;
  /** The marks drawn on a theme's own pieces, while a theme that has them is on. */
  themeUnitMark: ThemeUnitMark;
  /** Percentage scale of every unit piece on the map. See `UNIT_SIZE`. */
  unitSize: number;
  uiSpacing: UiSpacing;
  /** Full territory names ("Budapest") or upper-case abbreviations ("BUD"). */
  territoryNames: TerritoryNames;
  /** What the compact order buttons show: icons, or the letters H, M, S, C (R, D in retreats). */
  orderButtons: OrderButtons;
  /** Where desktop map zoom controls sit, or 'hidden' to hide them. */
  cameraPosition: CameraPosition;
  /** Ease the map between zoom levels on the zoom and fit buttons, instead of jumping. */
  smoothZoom: boolean;
  /** How Great Powers are ordered in the standings list. */
  standingsSort: StandingsSort;
  /** What scrolling over the map does: guess trackpad or mouse, always zoom, or always pan. */
  scrollAction: ScrollAction;
  /** The master sound switch: off silences every event below. */
  soundNotifications: boolean;
  /** Which match events play their sound. */
  soundEvents: SoundEventPrefs;
  /** Play sounds always, or only while the tab is in the background. */
  soundWhen: SoundWhen;
}

/** What a player sees until they choose: Piece at Classic size with separate stars. */
export const DEFAULT_DISPLAY_PREFS: DisplayPrefs = {
  theme: '1901',
  mapLook: null,
  pieceStyle: 'compact',
  unitMark: 'icons',
  themeUnitMark: 'theme',
  unitSize: 155,
  uiSpacing: 'normal',
  territoryNames: 'full',
  orderButtons: 'symbols',
  cameraPosition: 'top-left',
  smoothZoom: true,
  standingsSort: 'score',
  scrollAction: 'zoom',
  soundNotifications: true,
  soundEvents: {
    dm: true,
    public: true,
    anon: true,
    turn: true,
    vote: true,
    admin: true,
  },
  soundWhen: 'always',
};

export const THEME_LABELS: Record<
  Theme,
  { name: string; description: string }
> = {
  '1901': {
    name: '1901',
    description:
      'Dark umber, engraved brass, sealing wax, letters and telegrams.',
  },
  slate: {
    name: 'Slate',
    description: 'Dark slate with brass accents.',
  },
  aero: {
    name: 'Frutiger Aero',
    description: 'Glossy glass pills with a soft highlight.',
  },
};

export const SOUND_EVENT_LABELS: Record<
  SoundEvent,
  { name: string; description: string }
> = {
  dm: {
    name: 'New private message',
    description: 'A signed message in one of your private threads.',
  },
  public: {
    name: 'New public message',
    description: 'A signed message in the public box.',
  },
  anon: {
    name: 'New anonymous message',
    description: 'An unsigned message, public or in a group thread.',
  },
  turn: {
    name: 'New turn',
    description: 'A phase resolves. Louder when your orders are due.',
  },
  vote: {
    name: 'Clock vote',
    description: 'A vote on the phase length opens.',
  },
  admin: {
    name: 'Host action',
    description: 'The host edits the board, rolls back or changes the clock.',
  },
};

export const SOUND_WHEN_LABELS: Record<
  SoundWhen,
  { name: string; description: string }
> = {
  always: {
    name: 'Always',
    description: 'While the game is on screen, too.',
  },
  background: {
    name: 'Only in a background tab',
    description: 'Only when you are looking at another tab or window.',
  },
};

export const UNIT_MARK_LABELS: Record<UnitMark, string> = {
  icons: 'Swords and ship',
  vehicles: 'Tank and warship',
  letters: 'A and F letters',
};

export const UI_SPACING_LABELS: Record<
  UiSpacing,
  { name: string; description: string }
> = {
  compact: {
    name: 'Compact',
    description: 'Tighter spacing and one-line order rows.',
  },
  normal: {
    name: 'Normal',
    description: 'Standard spacing and full order cards.',
  },
};

export const TERRITORY_NAME_LABELS: Record<
  TerritoryNames,
  { name: string; description: string }
> = {
  full: {
    name: 'Full names',
    description: 'Budapest, Mid-Atlantic Ocean',
  },
  abbreviated: {
    name: 'Abbreviations',
    description: 'BUD, MAO',
  },
};

export const ORDER_BUTTON_LABELS: Record<
  OrderButtons,
  { name: string; description: string }
> = {
  symbols: {
    name: 'Symbols',
    description: 'A shield, arrow, crosshair and anchor.',
  },
  letters: {
    name: 'Letters',
    description: 'H, M, S and C for Hold, Move, Support and Convoy.',
  },
};

export const SCROLL_ACTION_LABELS: Record<
  ScrollAction,
  { name: string; description: string }
> = {
  auto: {
    name: 'Automatic',
    description: 'Trackpad pans, mouse wheel zooms.',
  },
  zoom: {
    name: 'Mouse',
    description: 'Scroll wheel and pinch zoom.',
  },
  pan: {
    name: 'Trackpad',
    description: 'Scroll to pan, pinch to zoom.',
  },
};

export const STANDINGS_SORT_LABELS: Record<
  StandingsSort,
  { name: string; description: string }
> = {
  score: {
    name: 'By Score',
    description: 'Sort by Supply Centers and units with numeric ranks.',
  },
  default: {
    name: 'Default',
    description: 'Standard canonical Great Power order.',
  },
};

export const CAMERA_POSITION_LABELS: Record<
  CameraPosition,
  { name: string; description: string }
> = {
  'top-left': {
    name: 'Top left',
    description: 'Floating in the upper-left corner.',
  },
  'top-right': {
    name: 'Top right',
    description: 'Floating in the upper-right corner.',
  },
  'bottom-left': {
    name: 'Bottom left',
    description: 'Floating in the lower-left corner.',
  },
  'bottom-right': {
    name: 'Bottom right',
    description: 'Floating in the lower-right corner.',
  },
  hidden: {
    name: 'Hidden',
    description: 'Hide the map zoom buttons.',
  },
};

export const DISPLAY_PREFS_STORAGE_KEY = 'traitorous_display_prefs';

const isTheme = (value: unknown): value is Theme =>
  THEMES.includes(value as Theme);

/** Looks belong to maps, not to this file, so any id of the manifest's own shape is kept. */
const isMapLook = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(value);

const isPieceStyle = (value: unknown): value is PieceStyle =>
  PIECE_STYLES.includes(value as PieceStyle);

const isUnitMark = (value: unknown): value is UnitMark =>
  UNIT_MARKS.includes(value as UnitMark);

const isThemeUnitMark = (value: unknown): value is ThemeUnitMark =>
  THEME_UNIT_MARKS.includes(value as ThemeUnitMark);

const isUiSpacing = (value: unknown): value is UiSpacing =>
  UI_SPACINGS.includes(value as UiSpacing);

const isTerritoryNames = (value: unknown): value is TerritoryNames =>
  TERRITORY_NAMES.includes(value as TerritoryNames);

const isOrderButtons = (value: unknown): value is OrderButtons =>
  ORDER_BUTTONS.includes(value as OrderButtons);

const isCameraPosition = (value: unknown): value is CameraPosition =>
  CAMERA_POSITIONS.includes(value as CameraPosition);

const isScrollAction = (value: unknown): value is ScrollAction =>
  SCROLL_ACTIONS.includes(value as ScrollAction);

const isStandingsSort = (value: unknown): value is StandingsSort =>
  STANDINGS_SORTS.includes(value as StandingsSort);

const isSoundWhen = (value: unknown): value is SoundWhen =>
  SOUND_WHENS.includes(value as SoundWhen);

function sanitizeSoundEvents(raw: unknown): SoundEventPrefs {
  const candidate = (
    raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  ) as Partial<Record<SoundEvent, unknown>>;
  const result = { ...DEFAULT_DISPLAY_PREFS.soundEvents };
  for (const event of SOUND_EVENTS) {
    const value = candidate[event];
    if (typeof value === 'boolean') result[event] = value;
  }
  return result;
}

function snapAndClampUnitSize(value: number): number {
  const stepped = Math.round(value / UNIT_SIZE.step) * UNIT_SIZE.step;
  return Math.min(UNIT_SIZE.max, Math.max(UNIT_SIZE.min, stepped));
}

/** The nearest slider step inside the range, or the default for anything but a number. */
function sanitizeUnitSize(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_DISPLAY_PREFS.unitSize;
  }
  return snapAndClampUnitSize(raw);
}

const V1_DEFAULT_UNIT_SIZE = 100;
const V1_STYLE_RATIOS: Record<string, number> = {
  classic: 1 / 0.65,
  seated: 0.76 / 0.65,
};

function migratePiecePrefs(
  candidate: Partial<Record<keyof DisplayPrefs, unknown>>,
): { pieceStyle: PieceStyle; unitSize: number } {
  const rawStyle = candidate.pieceStyle;
  if (typeof rawStyle === 'string' && rawStyle in V1_STYLE_RATIOS) {
    const v1Size =
      typeof candidate.unitSize === 'number' &&
      Number.isFinite(candidate.unitSize)
        ? candidate.unitSize
        : V1_DEFAULT_UNIT_SIZE;
    return {
      pieceStyle: 'compact',
      unitSize: snapAndClampUnitSize(v1Size * V1_STYLE_RATIOS[rawStyle]),
    };
  }
  return {
    pieceStyle: isPieceStyle(rawStyle)
      ? rawStyle
      : DEFAULT_DISPLAY_PREFS.pieceStyle,
    unitSize: sanitizeUnitSize(candidate.unitSize),
  };
}

/** The change that flips the screen between compact and normal spacing. */
export function toggledUiSpacing(prefs: DisplayPrefs): Partial<DisplayPrefs> {
  return { uiSpacing: prefs.uiSpacing === 'compact' ? 'normal' : 'compact' };
}

/** Keeps each valid setting, migrates retired piece options, and falls back to defaults. */
export function sanitizeDisplayPrefs(raw: unknown): DisplayPrefs {
  const candidate = (raw && typeof raw === 'object' ? raw : {}) as Partial<
    Record<keyof DisplayPrefs, unknown>
  >;
  const { pieceStyle, unitSize } = migratePiecePrefs(candidate);
  return {
    theme: isTheme(candidate.theme)
      ? candidate.theme
      : DEFAULT_DISPLAY_PREFS.theme,
    mapLook: isMapLook(candidate.mapLook)
      ? candidate.mapLook
      : DEFAULT_DISPLAY_PREFS.mapLook,
    pieceStyle,
    unitMark: isUnitMark(candidate.unitMark)
      ? candidate.unitMark
      : DEFAULT_DISPLAY_PREFS.unitMark,
    themeUnitMark: isThemeUnitMark(candidate.themeUnitMark)
      ? candidate.themeUnitMark
      : DEFAULT_DISPLAY_PREFS.themeUnitMark,
    unitSize,
    uiSpacing: isUiSpacing(candidate.uiSpacing)
      ? candidate.uiSpacing
      : DEFAULT_DISPLAY_PREFS.uiSpacing,
    territoryNames: isTerritoryNames(candidate.territoryNames)
      ? candidate.territoryNames
      : DEFAULT_DISPLAY_PREFS.territoryNames,
    orderButtons: isOrderButtons(candidate.orderButtons)
      ? candidate.orderButtons
      : DEFAULT_DISPLAY_PREFS.orderButtons,
    cameraPosition: isCameraPosition(candidate.cameraPosition)
      ? candidate.cameraPosition
      : DEFAULT_DISPLAY_PREFS.cameraPosition,
    smoothZoom:
      typeof candidate.smoothZoom === 'boolean'
        ? candidate.smoothZoom
        : DEFAULT_DISPLAY_PREFS.smoothZoom,
    standingsSort: isStandingsSort(candidate.standingsSort)
      ? candidate.standingsSort
      : DEFAULT_DISPLAY_PREFS.standingsSort,
    scrollAction: isScrollAction(candidate.scrollAction)
      ? candidate.scrollAction
      : DEFAULT_DISPLAY_PREFS.scrollAction,
    soundNotifications:
      typeof candidate.soundNotifications === 'boolean'
        ? candidate.soundNotifications
        : DEFAULT_DISPLAY_PREFS.soundNotifications,
    soundEvents: sanitizeSoundEvents(candidate.soundEvents),
    soundWhen: isSoundWhen(candidate.soundWhen)
      ? candidate.soundWhen
      : DEFAULT_DISPLAY_PREFS.soundWhen,
  };
}

/** Returns the choice saved in this browser, or null if nothing was ever chosen here. */
export function readStoredDisplayPrefs(): DisplayPrefs | null {
  try {
    const raw = localStorage.getItem(DISPLAY_PREFS_STORAGE_KEY);
    return raw ? sanitizeDisplayPrefs(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** What is saved, as written, so settings this version does not know are kept. */
function readRawStoredPrefs(): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(DISPLAY_PREFS_STORAGE_KEY) ?? 'null',
    );
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Saves the settings that changed, merged into what is saved. Writing only the change means a
 * tab that has not yet heard of another tab's choice, or an older version that does not know a
 * setting, cannot put back its own stale copy of everything else. Migrates retired scaled styles
 * once so subsequent reads never re-scale `unitSize`.
 */
export function writeStoredDisplayPrefs(change: Partial<DisplayPrefs>): void {
  try {
    const raw = readRawStoredPrefs();
    const migrated =
      typeof raw.pieceStyle === 'string' && raw.pieceStyle in V1_STYLE_RATIOS
        ? migratePiecePrefs(raw)
        : {};
    localStorage.setItem(
      DISPLAY_PREFS_STORAGE_KEY,
      JSON.stringify({ ...raw, ...migrated, ...change }),
    );
  } catch {
    // Private windows can refuse storage. The choice still applies for this visit.
  }
}
