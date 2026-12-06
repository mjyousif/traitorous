import type { PieceMarkers } from '../../../../pieces/pieceStyleSpec';
import { GLASS_MARKERS } from './glassMarkers';
import { INK_BRASS_MARKERS } from './inkBrassMarkers';
import type { UnitMarkerSet } from './markerTypes';
import { STANDARD_MARKERS } from './standardMarkers';

export type {
  UnitBannerKind,
  UnitMarkerSet,
  UnitRingsProps,
} from './markerTypes';

/** The unit markers for each piece style's `markers` (`PieceStyleSpec`). */
export const UNIT_MARKERS: Record<PieceMarkers, UnitMarkerSet> = {
  standard: STANDARD_MARKERS,
  inkBrass: INK_BRASS_MARKERS,
  glass: GLASS_MARKERS,
};
