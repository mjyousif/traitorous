import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CAMERA_POSITION_LABELS,
  CAMERA_POSITIONS,
  DEFAULT_DISPLAY_PREFS,
  type DisplayPrefs,
  ORDER_BUTTON_LABELS,
  ORDER_BUTTONS,
  PIECE_STYLES,
  readStoredDisplayPrefs,
  SCROLL_ACTION_LABELS,
  SCROLL_ACTIONS,
  sanitizeDisplayPrefs,
  THEME_LABELS,
  THEME_UNIT_MARKS,
  THEMES,
  UI_SPACING_LABELS,
  UI_SPACINGS,
  UNIT_MARK_LABELS,
  UNIT_MARKS,
  writeStoredDisplayPrefs,
} from './displayPrefs';

const COMPACT_AND_TANKS: DisplayPrefs = {
  theme: 'aero',
  mapLook: 'pearl',
  pieceStyle: 'compact',
  unitMark: 'vehicles',
  themeUnitMark: 'letters',
  unitSize: 125,
  uiSpacing: 'normal',
  territoryNames: 'full',
  orderButtons: 'symbols',
  cameraPosition: 'top-right',
  smoothZoom: true,
  standingsSort: 'default',
  scrollAction: 'auto',
  soundNotifications: true,
  soundEvents: { ...DEFAULT_DISPLAY_PREFS.soundEvents, admin: false },
  soundWhen: 'always',
};
const COMPACT_LETTERS: DisplayPrefs = {
  theme: '1901',
  mapLook: null,
  pieceStyle: 'compact',
  unitMark: 'letters',
  themeUnitMark: 'theme',
  unitSize: 80,
  uiSpacing: 'compact',
  territoryNames: 'abbreviated',
  orderButtons: 'letters',
  cameraPosition: 'top-left',
  smoothZoom: false,
  standingsSort: 'score',
  scrollAction: 'auto',
  soundNotifications: false,
  soundEvents: DEFAULT_DISPLAY_PREFS.soundEvents,
  soundWhen: 'background',
};

describe('sanitizeDisplayPrefs', () => {
  it('keeps a smooth zoom choice and repairs anything but true or false', () => {
    expect(sanitizeDisplayPrefs({ smoothZoom: false }).smoothZoom).toBe(false);
    expect(sanitizeDisplayPrefs({ smoothZoom: true }).smoothZoom).toBe(true);
    for (const junk of ['false', 0, null, {}]) {
      expect(sanitizeDisplayPrefs({ smoothZoom: junk }).smoothZoom).toBe(
        DEFAULT_DISPLAY_PREFS.smoothZoom,
      );
    }
  });

  it('keeps valid settings', () => {
    expect(sanitizeDisplayPrefs(COMPACT_AND_TANKS)).toEqual(COMPACT_AND_TANKS);
    expect(sanitizeDisplayPrefs(COMPACT_LETTERS)).toEqual(COMPACT_LETTERS);
  });

  it('accepts every option the menu offers', () => {
    for (const pieceStyle of PIECE_STYLES) {
      for (const unitMark of UNIT_MARKS) {
        for (const uiSpacing of UI_SPACINGS) {
          expect(
            sanitizeDisplayPrefs({
              pieceStyle,
              unitMark,
              uiSpacing,
            }),
          ).toEqual({
            theme: '1901',
            mapLook: null,
            pieceStyle,
            unitMark,
            themeUnitMark: 'theme',
            unitSize: DEFAULT_DISPLAY_PREFS.unitSize,
            uiSpacing,
            territoryNames: 'full',
            orderButtons: 'symbols',
            cameraPosition: 'top-left',
            smoothZoom: true,
            standingsSort: 'score',
            scrollAction: 'zoom',
            soundNotifications: true,
            soundEvents: DEFAULT_DISPLAY_PREFS.soundEvents,
            soundWhen: 'always',
          });
        }
      }
    }
  });

  it('falls back to the default for anything that is not a settings object', () => {
    for (const junk of [null, undefined, 'seated', 7, [], true]) {
      expect(sanitizeDisplayPrefs(junk)).toEqual(DEFAULT_DISPLAY_PREFS);
    }
  });

  it("keeps the marks picked for a theme's pieces, and the theme's own by default", () => {
    for (const themeUnitMark of THEME_UNIT_MARKS) {
      expect(sanitizeDisplayPrefs({ themeUnitMark }).themeUnitMark).toBe(
        themeUnitMark,
      );
    }
    // Saved before the choice existed, or a theme's own mark name: the theme's marks.
    expect(sanitizeDisplayPrefs({}).themeUnitMark).toBe('theme');
    expect(
      sanitizeDisplayPrefs({ themeUnitMark: 'kriegsspiel' }).themeUnitMark,
    ).toBe('theme');
  });

  it('repairs a bad setting without losing the good one', () => {
    expect(
      sanitizeDisplayPrefs({ pieceStyle: 'hologram', unitMark: 'vehicles' }),
    ).toEqual({
      ...DEFAULT_DISPLAY_PREFS,
      unitMark: 'vehicles',
    });
    expect(sanitizeDisplayPrefs({ pieceStyle: 'seated' })).toEqual({
      ...DEFAULT_DISPLAY_PREFS,
      pieceStyle: 'compact',
      unitSize: 115,
    });
  });

  it('migrates retired piece styles and nato marks idempotently', () => {
    const classic = sanitizeDisplayPrefs({ pieceStyle: 'classic' });
    expect(classic.pieceStyle).toBe('compact');
    expect(classic.unitSize).toBe(155);
    expect(sanitizeDisplayPrefs(classic)).toEqual(classic);

    const largeClassic = sanitizeDisplayPrefs({
      pieceStyle: 'classic',
      unitSize: 150,
    });
    expect(largeClassic.pieceStyle).toBe('compact');
    expect(largeClassic.unitSize).toBe(200);

    const seated = sanitizeDisplayPrefs({
      pieceStyle: 'seated',
      unitSize: 80,
    });
    expect(seated.pieceStyle).toBe('compact');
    expect(seated.unitSize).toBe(95);
    expect(sanitizeDisplayPrefs(seated)).toEqual(seated);

    const flags = sanitizeDisplayPrefs({
      pieceStyle: 'flags',
      unitSize: 120,
    });
    expect(flags.pieceStyle).toBe('compact');
    expect(flags.unitSize).toBe(120);

    const nameplate = sanitizeDisplayPrefs({
      pieceStyle: 'nameplate',
      unitSize: 90,
    });
    expect(nameplate.pieceStyle).toBe('compact');
    expect(nameplate.unitSize).toBe(90);

    const compact = sanitizeDisplayPrefs({
      pieceStyle: 'compact',
      unitSize: 100,
    });
    expect(compact.pieceStyle).toBe('compact');
    expect(compact.unitSize).toBe(100);

    const nato = sanitizeDisplayPrefs({
      unitMark: 'nato',
      themeUnitMark: 'nato',
    });
    expect(nato.unitMark).toBe('icons');
    expect(nato.themeUnitMark).toBe('theme');
  });

  it('keeps every theme and falls back to the default for an unknown one', () => {
    for (const theme of THEMES) {
      expect(sanitizeDisplayPrefs({ theme }).theme).toBe(theme);
      expect(THEME_LABELS[theme].name).toBeTruthy();
    }
    expect(sanitizeDisplayPrefs({ theme: 'default' }).theme).toBe('1901');
    expect(sanitizeDisplayPrefs({ theme: 'vaporwave' }).theme).toBe('1901');
    expect(sanitizeDisplayPrefs({ theme: 7 }).theme).toBe('1901');
  });

  it('keeps any map look id, since looks belong to maps, and drops what cannot be one', () => {
    expect(sanitizeDisplayPrefs({ mapLook: 'lamplit' }).mapLook).toBe(
      'lamplit',
    );
    for (const bad of ['', 'Not An Id', 'x'.repeat(40), 7, null, undefined]) {
      expect(sanitizeDisplayPrefs({ mapLook: bad }).mapLook).toBeNull();
    }
  });

  it('repairs corrupted sound settings one switch at a time (#552)', () => {
    const repaired = sanitizeDisplayPrefs({
      soundNotifications: 'yes',
      soundEvents: { dm: false, anon: 'off', admin: 0, bogus: true },
      soundWhen: 'sometimes',
    });
    expect(repaired.soundNotifications).toBe(true);
    expect(repaired.soundEvents).toEqual({
      ...DEFAULT_DISPLAY_PREFS.soundEvents,
      dm: false,
    });
    expect(repaired.soundWhen).toBe('always');
    for (const junk of [null, 'all', [true, false], 3]) {
      expect(sanitizeDisplayPrefs({ soundEvents: junk }).soundEvents).toEqual(
        DEFAULT_DISPLAY_PREFS.soundEvents,
      );
    }
  });

  it('keeps an old single-switch choice as the master switch', () => {
    const old = sanitizeDisplayPrefs({ soundNotifications: false });
    expect(old.soundNotifications).toBe(false);
    expect(old.soundEvents).toEqual(DEFAULT_DISPLAY_PREFS.soundEvents);
  });

  it('keeps either territory name choice and repairs a bad one', () => {
    expect(
      sanitizeDisplayPrefs({ territoryNames: 'abbreviated' }).territoryNames,
    ).toBe('abbreviated');
    expect(
      sanitizeDisplayPrefs({ territoryNames: 'tiny' }).territoryNames,
    ).toBe('full');
  });

  it('keeps either order button choice and repairs a bad one', () => {
    for (const mode of ORDER_BUTTONS) {
      expect(sanitizeDisplayPrefs({ orderButtons: mode }).orderButtons).toBe(
        mode,
      );
    }
    expect(sanitizeDisplayPrefs({ orderButtons: 'emoji' }).orderButtons).toBe(
      'symbols',
    );
  });

  it('keeps any camera position choice and repairs a bad one', () => {
    for (const pos of [
      'top-left',
      'top-right',
      'bottom-left',
      'bottom-right',
      'hidden',
    ] as const) {
      expect(sanitizeDisplayPrefs({ cameraPosition: pos }).cameraPosition).toBe(
        pos,
      );
    }
    expect(
      sanitizeDisplayPrefs({ cameraPosition: 'center' }).cameraPosition,
    ).toBe('top-left');
  });

  it('keeps any scroll action choice and repairs a bad one', () => {
    for (const action of SCROLL_ACTIONS) {
      expect(sanitizeDisplayPrefs({ scrollAction: action }).scrollAction).toBe(
        action,
      );
    }
    expect(sanitizeDisplayPrefs({ scrollAction: 'tilt' }).scrollAction).toBe(
      'zoom',
    );
  });

  it('drops fields it does not recognise', () => {
    expect(
      sanitizeDisplayPrefs({ ...COMPACT_AND_TANKS, extra: 'value' }),
    ).toEqual(COMPACT_AND_TANKS);
  });
});

describe('option labels', () => {
  it('names every option', () => {
    expect(Object.keys(UNIT_MARK_LABELS).sort()).toEqual(
      [...UNIT_MARKS].sort(),
    );
    expect(Object.keys(UI_SPACING_LABELS).sort()).toEqual(
      [...UI_SPACINGS].sort(),
    );
    expect(Object.keys(ORDER_BUTTON_LABELS).sort()).toEqual(
      [...ORDER_BUTTONS].sort(),
    );
    expect(Object.keys(CAMERA_POSITION_LABELS).sort()).toEqual(
      [...CAMERA_POSITIONS].sort(),
    );
    expect(Object.keys(SCROLL_ACTION_LABELS).sort()).toEqual(
      [...SCROLL_ACTIONS].sort(),
    );
  });
});

describe('device storage', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
  });

  it('reads back what was saved', () => {
    writeStoredDisplayPrefs(COMPACT_AND_TANKS);
    expect(readStoredDisplayPrefs()).toEqual(COMPACT_AND_TANKS);
  });

  it('merges a change into what is saved, keeping settings it does not know', () => {
    localStorage.setItem(
      'traitorous_display_prefs',
      JSON.stringify({ theme: 'aero', futureSetting: 'x' }),
    );
    writeStoredDisplayPrefs({ unitMark: 'vehicles' });
    expect(
      JSON.parse(localStorage.getItem('traitorous_display_prefs') ?? ''),
    ).toEqual({
      theme: 'aero',
      futureSetting: 'x',
      unitMark: 'vehicles',
    });
  });

  it('migrates a retired seated blob once when writing a partial change and preserves unknown fields', () => {
    localStorage.setItem(
      'traitorous_display_prefs',
      JSON.stringify({
        pieceStyle: 'seated',
        unitSize: 80,
        futureSetting: 'x',
      }),
    );
    writeStoredDisplayPrefs({ theme: '1901' });
    expect(
      JSON.parse(localStorage.getItem('traitorous_display_prefs') ?? ''),
    ).toEqual({
      pieceStyle: 'compact',
      unitSize: 95,
      futureSetting: 'x',
      theme: '1901',
    });
    expect(readStoredDisplayPrefs()?.unitSize).toBe(95);
  });

  it('lets an explicit unitSize change override v1 migration while still migrating pieceStyle', () => {
    localStorage.setItem(
      'traitorous_display_prefs',
      JSON.stringify({ pieceStyle: 'classic', unitSize: 100 }),
    );
    writeStoredDisplayPrefs({ unitSize: 130 });
    expect(
      JSON.parse(localStorage.getItem('traitorous_display_prefs') ?? ''),
    ).toEqual({
      pieceStyle: 'compact',
      unitSize: 130,
    });
  });

  it('starts afresh over saved data that is not an object', () => {
    localStorage.setItem('traitorous_display_prefs', '[1,2]');
    writeStoredDisplayPrefs({ unitMark: 'letters' });
    expect(readStoredDisplayPrefs()?.unitMark).toBe('letters');
  });

  it('reports nothing saved as null, which is different from choosing the default', () => {
    expect(readStoredDisplayPrefs()).toBeNull();
  });

  it('treats unreadable saved data as nothing saved', () => {
    localStorage.setItem('traitorous_display_prefs', '{not json');
    expect(readStoredDisplayPrefs()).toBeNull();
  });

  it('survives a browser that refuses storage', () => {
    const refuse = () => {
      throw new Error('storage disabled');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });

    expect(readStoredDisplayPrefs()).toBeNull();
    expect(() => writeStoredDisplayPrefs(COMPACT_AND_TANKS)).not.toThrow();
  });
});

describe('unit size', () => {
  const sizeOf = (unitSize: unknown) =>
    sanitizeDisplayPrefs({ unitSize }).unitSize;

  it('keeps a size on the slider', () => {
    expect(sizeOf(75)).toBe(75);
    expect(sizeOf(125)).toBe(125);
    expect(sizeOf(200)).toBe(200);
  });

  it('clamps to the range and rounds to a step', () => {
    expect(sizeOf(0)).toBe(75);
    expect(sizeOf(9000)).toBe(200);
    expect(sizeOf(113)).toBe(115);
  });

  it('falls back to the default for anything but a finite number', () => {
    for (const bad of [undefined, null, '120', Number.NaN, Infinity]) {
      expect(sizeOf(bad)).toBe(DEFAULT_DISPLAY_PREFS.unitSize);
    }
  });
});
