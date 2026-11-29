import type { PieceStyle } from '../../utils/displayPrefs';

export type UnitAnchorMode = 'unit' | 'name';
export type StarPlacementMode = 'separate' | 'on-unit' | 'carried-on-unit';

/**
 * Declarative description of how a piece style binds onto the shared canonical map layout.
 * Layout coordinates live once in `mapLayouts.ts`; styles vary only in where they anchor
 * units, how they place supply-center stars, and how pieces render.
 */
export interface PieceStyleSpec {
  /** Where the unit sits inside a province (`unit` slot vs. `name` slot; split coasts always use their coast point). */
  unitAnchor: UnitAnchorMode;
  /** Whether stars stay in their own slot (`separate`), sit beneath the unit (`on-unit`), or ride on the unit (`carried-on-unit`). */
  starMode: StarPlacementMode;
  /** Scale passed to `<SupplyStar>` when drawn on the map. */
  starScale: number;
  /** Disc scale for disc-based styles (`classic`, `seated`, `compact`). */
  discScale?: number;
  /** How far order arrows stop short of a piece, relative to the classic token. */
  arrowScale: number;
  /** Whether an occupied province's rendered unit replaces its map name label (`nameplate`). */
  replacesOccupiedName: boolean;
}

export const PIECE_STYLE_SPECS: Record<PieceStyle, PieceStyleSpec> = {
  classic: {
    unitAnchor: 'unit',
    starMode: 'separate',
    starScale: 1,
    discScale: 1,
    arrowScale: 1,
    replacesOccupiedName: false,
  },
  seated: {
    unitAnchor: 'unit',
    starMode: 'carried-on-unit',
    starScale: 0.85,
    discScale: 0.76,
    arrowScale: 0.8,
    replacesOccupiedName: false,
  },
  compact: {
    unitAnchor: 'unit',
    starMode: 'separate',
    starScale: 0.65,
    discScale: 0.65,
    arrowScale: 0.7,
    replacesOccupiedName: false,
  },
  flags: {
    unitAnchor: 'unit',
    starMode: 'on-unit',
    starScale: 0.72,
    arrowScale: 0.7,
    replacesOccupiedName: false,
  },
  nameplate: {
    unitAnchor: 'name',
    starMode: 'separate',
    starScale: 0.65,
    arrowScale: 0.8,
    replacesOccupiedName: true,
  },
};

export function getPieceStyleSpec(style: PieceStyle): PieceStyleSpec {
  return PIECE_STYLE_SPECS[style];
}
