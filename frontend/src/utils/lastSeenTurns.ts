/** `localStorage` key: the last live turn this browser saw in each game, and its centres then. */
export const LAST_SEEN_TURNS_KEY = 'traitorous_last_seen_turns';

/** How many games are remembered; the oldest seen is dropped past this. */
const MAX_GAMES = 50;

export interface SeenTurn {
  /** `turnKeyOf` of the live turn. */
  turn: string;
  /** The viewer's own supply centres on that turn, or null for a spectator. */
  centres: string[] | null;
  /** When it was seen, for dropping the oldest. */
  at: number;
}

type SeenTurns = Record<string, SeenTurn>;

function isSeenTurn(v: unknown): v is SeenTurn {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.turn === 'string' &&
    o.turn.split('|').length === 3 &&
    typeof o.at === 'number' &&
    (o.centres === null ||
      (Array.isArray(o.centres) &&
        o.centres.every((c) => typeof c === 'string')))
  );
}

/** Everything remembered, with anything a player edited into nonsense dropped. */
export function readSeenTurns(): SeenTurns {
  try {
    const raw = localStorage.getItem(LAST_SEEN_TURNS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(([, v]) =>
        isSeenTurn(v),
      ),
    ) as SeenTurns;
  } catch {
    return {};
  }
}

export function readSeenTurn(gameId: string): SeenTurn | null {
  return readSeenTurns()[gameId] ?? null;
}

export function rememberSeenTurn(gameId: string, seen: SeenTurn): void {
  const all = { ...readSeenTurns(), [gameId]: seen };
  const kept = Object.entries(all)
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, MAX_GAMES);
  try {
    localStorage.setItem(
      LAST_SEEN_TURNS_KEY,
      JSON.stringify(Object.fromEntries(kept)),
    );
  } catch {
    // Storage full or blocked: the toast for a missed phase is a nicety, not worth failing for.
  }
}
