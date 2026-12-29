// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMapLook } from '../map/mapPackStore';
import {
  DEFAULT_DISPLAY_PREFS,
  type DisplayPrefs,
  THEMES,
} from '../utils/displayPrefs';
import { useDisplayPrefs } from './useDisplayPrefs';

const STORAGE_KEY = 'traitorous_display_prefs';
const VEHICLES: DisplayPrefs = {
  theme: 'slate',
  mapLook: null,
  pieceStyle: 'compact',
  unitMark: 'vehicles',
  themeUnitMark: 'theme',
  unitSize: 80,
  uiSpacing: 'normal',
  territoryNames: 'full',
  orderButtons: 'symbols',
  cameraPosition: 'top-right',
  smoothZoom: true,
  standingsSort: 'score',
  scrollAction: 'auto',
  soundNotifications: true,
  soundEvents: DEFAULT_DISPLAY_PREFS.soundEvents,
  soundWhen: 'background',
};

const storedPrefs = () =>
  JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useDisplayPrefs in this browser', () => {
  it('starts on the defaults when nothing was chosen here', () => {
    const { result } = renderHook(() => useDisplayPrefs());
    expect(result.current.prefs).toEqual(DEFAULT_DISPLAY_PREFS);
  });

  it('writes the theme on <html> so portalled modals follow it', () => {
    const { result } = renderHook(() => useDisplayPrefs());
    expect(document.documentElement.dataset.theme).toBe('1901');
    act(() => result.current.updatePrefs({ theme: 'slate' }));
    expect(document.documentElement.dataset.theme).toBe('slate');
  });

  it("starts on this browser's saved choice", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(VEHICLES));
    const { result } = renderHook(() => useDisplayPrefs());
    expect(result.current.prefs).toEqual(VEHICLES);
  });

  it('replaces an edited or corrupt saved value setting by setting', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ pieceStyle: '3d', unitMark: 'vehicles' }),
    );
    const { result } = renderHook(() => useDisplayPrefs());
    expect(result.current.prefs).toEqual({
      ...DEFAULT_DISPLAY_PREFS,
      unitMark: 'vehicles',
    });
  });

  it('applies a change at once and saves only that setting in this browser', () => {
    const { result } = renderHook(() => useDisplayPrefs());
    act(() => result.current.updatePrefs({ unitMark: 'letters' }));
    expect(result.current.prefs.unitMark).toBe('letters');
    expect(storedPrefs()).toEqual({
      unitMark: 'letters',
    });
  });

  it('keeps settings this version does not know, so an older tab cannot erase them', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ pieceStyle: 'hologram', futureSetting: 7 }),
    );
    const { result } = renderHook(() => useDisplayPrefs());
    act(() => result.current.updatePrefs({ unitMark: 'letters' }));
    expect(storedPrefs()).toEqual({
      pieceStyle: 'hologram',
      futureSetting: 7,
      unitMark: 'letters',
    });
  });

  it("does not overwrite another tab's change with this tab's stale copy", () => {
    const { result } = renderHook(() => useDisplayPrefs());
    // Another tab picks vehicles; this tab, which has not heard yet, changes the theme
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ unitMark: 'vehicles' }));
    act(() => result.current.updatePrefs({ theme: 'aero' }));
    expect(storedPrefs()).toEqual({
      unitMark: 'vehicles',
      theme: 'aero',
    });
  });

  it('draws the default theme for a saved Aero while its flag is off, and keeps the choice', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ theme: 'aero' }));
    const { result, rerender } = renderHook(
      ({ aeroTheme }) => useDisplayPrefs(aeroTheme),
      { initialProps: { aeroTheme: false } },
    );
    expect(result.current.prefs.theme).toBe('1901');
    expect(document.documentElement.dataset.theme).toBe('1901');

    // Changing something else must not write the stand-in theme over the saved one
    act(() => result.current.updatePrefs({ unitMark: 'letters' }));
    expect(storedPrefs()).toEqual({ theme: 'aero', unitMark: 'letters' });

    rerender({ aeroTheme: true });
    expect(result.current.prefs.theme).toBe('aero');
    expect(document.documentElement.dataset.theme).toBe('aero');
  });

  it('changes the map only for a map style, never for a theme', () => {
    const { result } = renderHook(() => useDisplayPrefs(true));
    act(() => result.current.updatePrefs({ mapLook: 'lamplit' }));
    expect(getMapLook()).toBe('lamplit');
    for (const theme of THEMES) {
      act(() => result.current.updatePrefs({ theme }));
      expect(getMapLook()).toBe('lamplit');
    }
    act(() => result.current.updatePrefs({ mapLook: null }));
    expect(getMapLook()).toBeNull();
  });

  it('follows a change made in another tab', () => {
    const { result } = renderHook(() => useDisplayPrefs());
    act(() => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(VEHICLES));
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    });
    expect(result.current.prefs).toEqual(VEHICLES);
  });

  it('goes back to the defaults when another tab clears site storage', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(VEHICLES));
    const { result } = renderHook(() => useDisplayPrefs());
    act(() => {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(result.current.prefs).toEqual(DEFAULT_DISPLAY_PREFS);
  });

  it('ignores other keys changing in another tab', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(VEHICLES));
    const { result } = renderHook(() => useDisplayPrefs());
    const before = result.current.prefs;
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'traitorous_sidebar_widths' }),
      );
    });
    expect(result.current.prefs).toBe(before);
  });
});
