import type { GameState, Power, ProvinceInfo } from '../types/diplomacy';
import { isGameOver } from './gameOver';
import { powerShortName, supplyCenterOwners } from './powerHelpers';
import { provinceName, unitTypeName } from './turnFormat';

/** A turn as the toast names it. */
export interface TurnPoint {
  season: string;
  year: number;
  phase: string;
}

/** What a phase toast says. */
export interface PhaseSummary {
  title: string;
  /** The viewer's part, one short sentence per line; null for a spectator or a sandbox. */
  body: string | null;
}

/** `Spring|1902|Movement`, the key the turn is remembered by. */
export function turnKeyOf(t: TurnPoint): string {
  return `${t.season}|${t.year}|${t.phase}`;
}

export function parseTurnKey(key: string): TurnPoint | null {
  const [season, year, phase] = key.split('|');
  const y = Number(year);
  if (!season || !phase || !Number.isInteger(y)) return null;
  return { season, year: y, phase };
}

const label = (t: TurnPoint) => `${t.season} ${t.year} ${t.phase}`;

/** Spring Movement, Spring Retreats, Fall Movement, Fall Retreats, Winter Adjustments. */
function ordinal(t: TurnPoint): number {
  const slot =
    t.phase === 'Adjustments' || t.season === 'Winter'
      ? 4
      : (t.season === 'Fall' ? 2 : 0) + (t.phase === 'Retreats' ? 1 : 0);
  return t.year * 5 + slot;
}

/**
 * How many movement turns resolved between two turns. Retreats and adjustments that follow a
 * movement turn belong to it (and often play out at once), so Spring Movement → Fall Movement is
 * one, and coming back after a week of play is several.
 */
export function movementTurnsBetween(from: TurnPoint, to: TurnPoint): number {
  const start = ordinal(from);
  const end = ordinal(to);
  if (end <= start) return 0;
  let count = 0;
  for (let o = start; o < end; o += 1) {
    const slot = o % 5;
    if (slot === 0 || slot === 2) count += 1;
  }
  // A resolved retreat or adjustment phase with no movement turn of its own still counts once.
  return Math.max(count, 1);
}

/** "SMY", "SMY and BUL", "SMY, BUL and RUM". */
function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** The provinces whose supply centres `power` owns on this board. */
export function centresOf(
  state: Pick<GameState, 'ownership'>,
  power: Power,
  provinces: Record<string, ProvinceInfo>,
): string[] {
  return Object.entries(supplyCenterOwners(state.ownership ?? {}, provinces))
    .filter(([, owner]) => owner === power)
    .map(([prov]) => prov)
    .sort();
}

export interface PhaseSummaryInput {
  /** The live turn the viewer last saw. */
  from: TurnPoint;
  /** The board now, as the server sent it to this viewer. */
  state: GameState;
  /** The viewer's seat, or null for a spectator. Never `active_power`. */
  viewerPower: Power | null;
  /** The viewer's centres on the turn they last saw, when known. */
  previousCentres: string[] | null;
  provinces: Record<string, ProvinceInfo>;
  /** A solo or saved sandbox: the player stepped the turn, so nothing is "yours" to do. */
  sandbox?: boolean;
  /** Clock formatting, so tests are stable. */
  formatTime?: (unixSeconds: number) => string;
}

const defaultTime = (s: number) =>
  new Date(s * 1000).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

/**
 * The toast shown when a phase completes. It reads only the viewer's own board, before and after:
 * the centres they held, the units of theirs the server now shows dislodged, what the new phase
 * asks of them, and the winner when the game ends. A spectator gets the turn alone.
 */
export function buildPhaseSummary({
  from,
  state,
  viewerPower,
  previousCentres,
  provinces,
  sandbox = false,
  formatTime = defaultTime,
}: PhaseSummaryInput): PhaseSummary {
  const now: TurnPoint = state;
  const turns = movementTurnsBetween(from, now);
  const title = sandbox
    ? `Resolved ${label(from)}`
    : turns > 1
      ? `${turns} turns resolved since ${label(from)}`
      : `${label(from)} resolved`;

  const lines: string[] = [];
  if (isGameOver(state)) {
    lines.push(
      state.winner
        ? `${powerShortName(state.winner, state.map_id)} wins the game.`
        : `The game ends in a draw between ${list(
            (state.draw_powers ?? []).map((p) =>
              powerShortName(p, state.map_id),
            ),
          )}.`,
    );
  }
  if (!viewerPower || sandbox) {
    return { title, body: lines.length > 0 ? lines.join(' ') : null };
  }

  const name = (prov: string) => provinceName(provinces, prov);
  const dislodged = state.units.filter(
    (u) => u.power === viewerPower && u.is_dislodged,
  );
  for (const u of dislodged) {
    lines.push(
      `Your ${unitTypeName(u.unit_type).toLowerCase()} in ${name(u.province)} was dislodged.`,
    );
  }

  const centres = centresOf(state, viewerPower, provinces);
  if (previousCentres) {
    const before = new Set(previousCentres);
    const after = new Set(centres);
    const gained = centres.filter((p) => !before.has(p)).map(name);
    const lost = previousCentres.filter((p) => !after.has(p)).map(name);
    if (gained.length > 0 || lost.length > 0) {
      const parts = [
        gained.length > 0 ? `gained ${list(gained)}` : null,
        lost.length > 0 ? `lost ${list(lost)}` : null,
      ].filter(Boolean);
      lines.push(
        `You ${parts.join(' and ')} (${centres.length} centre${centres.length === 1 ? '' : 's'}).`,
      );
    }
  }

  if (!isGameOver(state)) {
    const owed = owedNext(state, viewerPower, dislodged.length, formatTime);
    if (owed) lines.push(owed);
  }
  return { title, body: lines.length > 0 ? lines.join(' ') : null };
}

/** What the new phase asks of the viewer, or null when it asks nothing. */
function owedNext(
  state: GameState,
  power: Power,
  dislodgedCount: number,
  formatTime: (s: number) => string,
): string | null {
  const now = `${state.season} ${state.year} ${state.phase}`;
  if (state.phase === 'Retreats') {
    return dislodgedCount > 0
      ? `${now}: ${dislodgedCount} unit${dislodgedCount === 1 ? '' : 's'} to retreat.`
      : null;
  }
  if (state.phase === 'Adjustments') {
    const count = state.builds?.[power]?.count ?? 0;
    if (count > 0) return `${now}: build ${count}.`;
    if (count < 0) return `${now}: disband ${-count}.`;
    return null;
  }
  const hasUnits = state.units.some((u) => u.power === power);
  if (!hasUnits) return null;
  const deadline =
    state.timer?.stage === 'running' && state.timer.deadline
      ? ` by ${formatTime(state.timer.deadline)}`
      : '';
  return `${now}: orders due${deadline}.`;
}
