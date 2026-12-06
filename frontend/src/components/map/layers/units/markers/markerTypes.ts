import type { ComponentType } from 'react';
import type { IssueSeverity } from '../../../../../types/diplomacy';
import type { PieceFrame, PieceUnitType } from '../../../../MapPiece';

/** What a unit's rings show: it lost its province, it is disbanding, or it was told to hold. */
export interface UnitRingsProps {
  frame: PieceFrame;
  unitType: PieceUnitType;
  unitId: string;
  dislodged: boolean;
  disbanding: boolean;
  holdRing: boolean;
}

/** The state banner under a piece. */
export type UnitBannerKind = 'dislodged' | 'disband';

/**
 * One way of marking a unit's state around its piece. `Rings` sit under the piece and grow
 * with it when it is lifted, `Over` is drawn on the piece's body (a crack, a cross), and the
 * badges and banner stay where the frame puts them.
 */
export interface UnitMarkerSet {
  Rings: ComponentType<UnitRingsProps>;
  Over: ComponentType<UnitRingsProps> | null;
  /** How opaque the piece is while it disbands. */
  disbandingOpacity: number;
  HoldBadge: ComponentType<{ count: number }>;
  IssueBadge: ComponentType<{ severity: IssueSeverity }>;
  Banner: ComponentType<{ kind: UnitBannerKind }>;
  /**
   * A short tag on an order (Bounced, Cut) in this set's look. Null keeps the order layers'
   * own red tags.
   */
  Tag: ComponentType<{ text: string }> | null;
}
