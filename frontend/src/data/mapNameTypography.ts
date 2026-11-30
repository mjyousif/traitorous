import type { ProvinceType } from '../types/diplomacy';

/** How a province's name is set, which depends only on what kind of province it is. */
export interface NameTypography {
  fontStyle: 'normal' | 'italic';
  fontWeight: number;
  /** Set the name in capitals. */
  uppercase: boolean;
  /** Draw a pale outline behind the letters, so they read over borders and arrows. */
  halo: boolean;
}

const LAND_NAME: NameTypography = {
  fontStyle: 'normal',
  fontWeight: 700,
  uppercase: false,
  halo: true,
};

const SEA_NAME: NameTypography = {
  fontStyle: 'italic',
  fontWeight: 400,
  uppercase: true,
  halo: false,
};

/**
 * Impassable terrain has no name on the map, so its entry is never drawn; it is
 * listed so every province type has a typography.
 */
export const NAME_TYPOGRAPHY: Record<ProvinceType, NameTypography> = {
  LAND: LAND_NAME,
  COAST: LAND_NAME,
  SEA: SEA_NAME,
  IMPASSABLE: LAND_NAME,
};
