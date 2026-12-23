import { DEFAULT_DISPLAY_PREFS, THEMES, type Theme } from './displayPrefs';

/**
 * Frutiger Aero is behind the server's `ENABLE_AERO_THEME` flag (`FeatureFlags.aeroTheme`).
 * While it is off the theme is neither offered nor drawn, but a saved choice of it is kept.
 */
const isThemeEnabled = (theme: Theme, aeroTheme: boolean): boolean =>
  theme !== 'aero' || aeroTheme;

/** The themes Display Settings offers. */
export function availableThemes(aeroTheme: boolean): Theme[] {
  return THEMES.filter((theme) => isThemeEnabled(theme, aeroTheme));
}

/** The theme to draw for a saved choice: the default theme in place of one that is off. */
export function shownTheme(saved: Theme, aeroTheme: boolean): Theme {
  return isThemeEnabled(saved, aeroTheme) ? saved : DEFAULT_DISPLAY_PREFS.theme;
}
