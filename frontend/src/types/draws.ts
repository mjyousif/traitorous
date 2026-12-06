import type { Power } from './diplomacy';

/** A draw some powers offered each other for the turn being played (`backend/engine/draws.py`). */
export interface DrawProposal {
  proposer: Power;
  /** Every power in the draw, the proposer included. */
  powers: Power[];
  accepted: Power[];
  season: string;
  year: number;
  phase: string;
}
