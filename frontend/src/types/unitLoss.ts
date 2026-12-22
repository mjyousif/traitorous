import type { Power, UnitType } from './diplomacy';

/** Why a unit went without its player ordering a disband. Mirrors `UnitLossReason`. */
export type UnitLossReason =
  | 'no_retreat'
  | 'retreat_failed'
  | 'no_order'
  | 'winter';

/** A unit a power lost without ordering its disband, and the phase that took it. */
export interface UnitLoss {
  power: Power;
  unit_type: UnitType;
  province: string;
  season: string;
  year: number;
  phase: string;
  reason: UnitLossReason;
}
