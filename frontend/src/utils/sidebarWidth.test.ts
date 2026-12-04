// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clampSidebarWidth,
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  readSavedSidebarWidths,
  saveSidebarWidths,
} from './sidebarWidth';

describe('sidebarWidth', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('clamps widths between min and max bounds', () => {
    expect(clampSidebarWidth(100)).toBe(MIN_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(900)).toBe(MAX_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(420.6)).toBe(421);
    expect(clampSidebarWidth(Number.NaN)).toBe(DEFAULT_SIDEBAR_WIDTH);
  });

  it('caps width so both sidebars leave room for the map', () => {
    expect(clampSidebarWidth(600, 1000, 360)).toBe(400);
    expect(clampSidebarWidth(600, 500, 360)).toBe(MIN_SIDEBAR_WIDTH);
  });

  it('persists and restores sidebar widths from localStorage', () => {
    expect(readSavedSidebarWidths()).toEqual({
      left: DEFAULT_SIDEBAR_WIDTH,
      right: DEFAULT_SIDEBAR_WIDTH,
    });

    saveSidebarWidths(410, 520);
    expect(readSavedSidebarWidths()).toEqual({ left: 410, right: 520 });
  });

  it('falls back to defaults on malformed localStorage data', () => {
    localStorage.setItem('traitorous_sidebar_widths', '{bad json');
    expect(readSavedSidebarWidths()).toEqual({
      left: DEFAULT_SIDEBAR_WIDTH,
      right: DEFAULT_SIDEBAR_WIDTH,
    });
  });
});
