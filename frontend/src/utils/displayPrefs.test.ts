import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CAMERA_POSITION_LABELS,
  CAMERA_POSITIONS,
  DEFAULT_DISPLAY_PREFS,
  type DisplayPrefs,
  ORDER_BUTTON_LABELS,
  ORDER_BUTTONS,
  PIECE_STYLE_LABELS,
  PIECE_STYLES,
  readStoredDisplayPrefs,
  resolveSignInPrefs,
  sanitizeDisplayPrefs,
  UI_SPACING_LABELS,
  UI_SPACINGS,
  UNIT_MARK_LABELS,
  UNIT_MARKS,
  writeStoredDisplayPrefs,
} from './displayPrefs';

const FLAGS_AND_TANKS: DisplayPrefs = {
  pieceStyle: 'flags',
  unitMark: 'vehicles',
  uiSpacing: 'normal',
  territoryNames: 'full',
  orderButtons: 'symbols',
  cameraPosition: 'top-right',
  standingsSort: 'default',
  soundNotifications: true,
};
const CLASSIC_LETTERS: DisplayPrefs = {
  pieceStyle: 'classic',
  unitMark: 'letters',
  uiSpacing: 'compact',
  territoryNames: 'abbreviated',
  orderButtons: 'letters',
  cameraPosition: 'top-left',
  standingsSort: 'score',
  soundNotifications: false,
};

describe('sanitizeDisplayPrefs', () => {
  it('keeps valid settings', () => {
    expect(sanitizeDisplayPrefs(FLAGS_AND_TANKS)).toEqual(FLAGS_AND_TANKS);
    expect(sanitizeDisplayPrefs(CLASSIC_LETTERS)).toEqual(CLASSIC_LETTERS);
  });

  it('accepts every option the menu offers', () => {
    for (const pieceStyle of PIECE_STYLES) {
      for (const unitMark of UNIT_MARKS) {
        for (const uiSpacing of UI_SPACINGS) {
          expect(
            sanitizeDisplayPrefs({ pieceStyle, unitMark, uiSpacing }),
          ).toEqual({
            pieceStyle,
            unitMark,
            uiSpacing,
            territoryNames: 'full',
            orderButtons: 'symbols',
            cameraPosition: 'top-left',
            standingsSort: 'score',
            soundNotifications: true,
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

  it('repairs a bad setting without losing the good one', () => {
    expect(
      sanitizeDisplayPrefs({ pieceStyle: 'hologram', unitMark: 'vehicles' }),
    ).toEqual({
      pieceStyle: DEFAULT_DISPLAY_PREFS.pieceStyle,
      unitMark: 'vehicles',
      uiSpacing: DEFAULT_DISPLAY_PREFS.uiSpacing,
      territoryNames: DEFAULT_DISPLAY_PREFS.territoryNames,
      orderButtons: DEFAULT_DISPLAY_PREFS.orderButtons,
      cameraPosition: DEFAULT_DISPLAY_PREFS.cameraPosition,
      standingsSort: DEFAULT_DISPLAY_PREFS.standingsSort,
      soundNotifications: DEFAULT_DISPLAY_PREFS.soundNotifications,
    });
    expect(sanitizeDisplayPrefs({ pieceStyle: 'flags' })).toEqual({
      pieceStyle: 'flags',
      unitMark: DEFAULT_DISPLAY_PREFS.unitMark,
      uiSpacing: DEFAULT_DISPLAY_PREFS.uiSpacing,
      territoryNames: DEFAULT_DISPLAY_PREFS.territoryNames,
      orderButtons: DEFAULT_DISPLAY_PREFS.orderButtons,
      cameraPosition: DEFAULT_DISPLAY_PREFS.cameraPosition,
      standingsSort: DEFAULT_DISPLAY_PREFS.standingsSort,
      soundNotifications: DEFAULT_DISPLAY_PREFS.soundNotifications,
    });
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

  it('drops fields it does not recognise', () => {
    expect(
      sanitizeDisplayPrefs({ ...FLAGS_AND_TANKS, extra: 'value' }),
    ).toEqual(FLAGS_AND_TANKS);
  });
});

describe('option labels', () => {
  it('names every option', () => {
    expect(Object.keys(PIECE_STYLE_LABELS).sort()).toEqual(
      [...PIECE_STYLES].sort(),
    );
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
    writeStoredDisplayPrefs(FLAGS_AND_TANKS);
    expect(readStoredDisplayPrefs()).toEqual(FLAGS_AND_TANKS);
  });

  it('reports nothing saved as null, which is different from choosing the default', () => {
    expect(readStoredDisplayPrefs()).toBeNull();
  });

  it('treats unreadable saved data as nothing saved', () => {
    localStorage.setItem('diplomacy_1901_display_prefs', '{not json');
    expect(readStoredDisplayPrefs()).toBeNull();
  });

  it('survives a browser that refuses storage', () => {
    const refuse = () => {
      throw new Error('storage disabled');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });

    expect(readStoredDisplayPrefs()).toBeNull();
    expect(() => writeStoredDisplayPrefs(FLAGS_AND_TANKS)).not.toThrow();
  });
});

describe('resolveSignInPrefs', () => {
  it('lets the account win when it has a saved choice', () => {
    expect(
      resolveSignInPrefs({
        accountPrefs: FLAGS_AND_TANKS,
        devicePrefs: CLASSIC_LETTERS,
        editedDuringFetch: false,
      }),
    ).toEqual({ apply: FLAGS_AND_TANKS, upload: null });
  });

  it('cleans what the account holds, since players can edit their own metadata', () => {
    expect(
      resolveSignInPrefs({
        accountPrefs: { pieceStyle: 'hologram' },
        devicePrefs: null,
        editedDuringFetch: false,
      }).apply,
    ).toEqual(DEFAULT_DISPLAY_PREFS);
  });

  it('uploads the device choice to an account with none', () => {
    expect(
      resolveSignInPrefs({
        accountPrefs: null,
        devicePrefs: FLAGS_AND_TANKS,
        editedDuringFetch: false,
      }),
    ).toEqual({ apply: null, upload: FLAGS_AND_TANKS });
  });

  it('pins nothing for someone who never chose, so they keep following the default', () => {
    expect(
      resolveSignInPrefs({
        accountPrefs: null,
        devicePrefs: null,
        editedDuringFetch: false,
      }),
    ).toEqual({ apply: null, upload: null });
  });

  it('keeps a change made while the account was loading, over what the account held', () => {
    expect(
      resolveSignInPrefs({
        accountPrefs: CLASSIC_LETTERS,
        devicePrefs: FLAGS_AND_TANKS,
        editedDuringFetch: true,
      }),
    ).toEqual({ apply: null, upload: FLAGS_AND_TANKS });
  });
});
