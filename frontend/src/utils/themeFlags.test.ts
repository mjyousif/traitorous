import { describe, expect, it } from 'vitest';
import { availableThemes, shownTheme } from './themeFlags';

describe('the Frutiger Aero flag', () => {
  it('offers Aero only while the flag is on', () => {
    expect(availableThemes(false)).toEqual(['1901', 'slate']);
    expect(availableThemes(true)).toEqual(['1901', 'slate', 'aero']);
  });

  it('draws the default theme for a saved Aero while the flag is off', () => {
    expect(shownTheme('aero', false)).toBe('1901');
    expect(shownTheme('aero', true)).toBe('aero');
  });

  it('leaves the other themes alone either way', () => {
    for (const aeroTheme of [false, true]) {
      expect(shownTheme('slate', aeroTheme)).toBe('slate');
      expect(shownTheme('1901', aeroTheme)).toBe('1901');
    }
  });
});
