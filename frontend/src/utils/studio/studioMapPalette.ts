import type { CountryTones } from '../../types/mapLook';
import type { Theme } from '../displayPrefs';

export interface StudioMapPalette {
  ocean: string;
  graticule: string;
  land: string;
  border: string;
  neutralFill: string;
  seaFill: string;
  defaultFillOpacity: number;
  countryTones?: CountryTones | null;
  territoryWash?: { width: number; opacity: number } | null;
}

export const STUDIO_MAP_LOOK_OPTIONS = [
  { value: 'table', label: 'Map Table' },
  { value: 'table-light', label: 'Map Table, light' },
  { value: 'classic', label: 'Classic' },
  { value: 'lamplit', label: 'Lamplit' },
  { value: 'pearl', label: 'Pearl' },
] as const;

export type StudioMapLookId = (typeof STUDIO_MAP_LOOK_OPTIONS)[number]['value'];

const PALETTES: Record<string, StudioMapPalette> = {
  table: {
    ocean: '#0b1a26',
    graticule: '#213c4f',
    land: '#3f3226',
    border: '#130c08',
    neutralFill: '#3f3226',
    seaFill: '#0b1a26',
    defaultFillOpacity: 0.86,
    countryTones: {
      land: { lightness: 0.39, keep: 0.06, chroma: 0.75 },
      edge: { lightness: 0.43, keep: 0.18, chroma: 0.9 },
      arrow: { lightness: 0.65, keep: 0.3, chroma: 0.62 },
    },
  },
  'table-light': {
    ocean: '#628598',
    graticule: '#4f7082',
    land: '#c8b592',
    border: '#5a2f16',
    neutralFill: '#c8b592',
    seaFill: '#628598',
    defaultFillOpacity: 0.86,
    countryTones: {
      land: { lightness: 0.6, keep: 0.4, chroma: 0.62 },
      edge: { lightness: 0.54, keep: 0.22, chroma: 0.87 },
      arrow: { lightness: 0.22, keep: 0.51, chroma: 0.99 },
    },
  },
  classic: {
    ocean: '#9ec5d6',
    graticule: '#7ca9bd',
    land: '#efd3b0',
    border: '#2f2a24',
    neutralFill: '#efd3b0',
    seaFill: '#9ec5d6',
    defaultFillOpacity: 0.48,
    countryTones: null,
  },
  lamplit: {
    ocean: '#1b1611',
    graticule: '#33291f',
    land: '#3a2a1c',
    border: '#1e160f',
    neutralFill: '#3a2a1c',
    seaFill: '#1b1611',
    defaultFillOpacity: 0.32,
    territoryWash: { width: 12, opacity: 0.81 },
    countryTones: {
      land: { lightness: 0.25, keep: 0.44, chroma: 0.75 },
      edge: { lightness: 0.45, keep: 0.24, chroma: 0.93 },
      arrow: { lightness: 0.69, keep: 0.2, chroma: 0.62 },
    },
  },
  pearl: {
    ocean: '#0c3b8f',
    graticule: '#2d5cad',
    land: '#f7f9fe',
    border: '#1e3a6e',
    neutralFill: '#f7f9fe',
    seaFill: '#0c3b8f',
    defaultFillOpacity: 0.65,
    countryTones: {
      land: { lightness: 0.22, keep: 0.8, chroma: 1.6 },
    },
  },
};

/**
 * Resolves the Studio map backdrop and province palette from Display Settings.
 * Prefers the chosen `mapLook`; otherwise matches the active app `theme`.
 */
export function resolveStudioMapPalette(
  theme?: Theme | null,
  mapLook?: string | null,
): StudioMapPalette {
  if (mapLook && PALETTES[mapLook]) return PALETTES[mapLook];
  if (theme === '1901') return PALETTES.lamplit;
  if (theme === 'aero') return PALETTES.pearl;
  return PALETTES.table;
}
