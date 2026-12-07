import {
  defaultGameRules,
  rulesProblem,
  sanitizeGameRules,
} from '../gameOptions/registry';
import type { GameOptionContext } from '../gameOptions/types';
import { DEFAULT_MAP_ID } from '../map/mapPackLoader';
import type {
  AuthUser,
  CreateGameRequest,
  GameRules,
  Power,
} from '../types/diplomacy';
import {
  defaultPace,
  type PaceDraft,
  paceProblem,
  paceSettings,
  sanitizePace,
} from './gamePace';

/** The longest name and passcode the server takes (`domain/requests.py`). */
export const MAX_GAME_NAME_LENGTH = 80;
export const MAX_PASSCODE_LENGTH = 64;

/** What the host has filled in on the new game page. */
export interface NewGameDraft {
  name: string;
  mapId: string;
  isPrivate: boolean;
  passcode: string;
  /** The country the host plays. */
  power: Power;
  /** How fast the match plays: the clock it starts with at Start. */
  pace: PaceDraft;
  rules: GameRules;
}

/** The settings of the last game created, offered again next time: never its name or passcode. */
export type RememberedGameSettings = Omit<NewGameDraft, 'name' | 'passcode'>;

/** `localStorage`: the settings of the last game this browser created. */
export const LAST_GAME_SETTINGS_KEY = 'traitorous_last_game_settings';
/** `sessionStorage`: a draft in progress, kept across a sign-in that reloads the page. */
export const NEW_GAME_DRAFT_KEY = 'traitorous_new_game_draft';

/** A fresh draft: a classic public game on `mapId`, as the first of its powers. */
export function defaultDraft(
  powers: readonly Power[],
  mapId: string = DEFAULT_MAP_ID,
): NewGameDraft {
  return {
    name: '',
    mapId,
    isPrivate: false,
    passcode: '',
    power: powers[0] ?? 'FRANCE',
    pace: defaultPace(),
    rules: defaultGameRules(),
  };
}

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return !!raw && typeof raw === 'object' && !Array.isArray(raw);
}

/**
 * Settings read back from storage, which a player can edit: only well-formed fields are kept,
 * and the rules go through `sanitizeGameRules`. Whether the map and power still exist is checked
 * once the page knows the maps (`useNewGameDraft`).
 */
export function sanitizeRememberedSettings(
  raw: unknown,
): Partial<RememberedGameSettings> {
  if (!isRecord(raw)) return {};
  const out: Partial<RememberedGameSettings> = {
    rules: sanitizeGameRules(raw.rules),
    pace: sanitizePace(raw.pace),
  };
  if (typeof raw.mapId === 'string' && /^[a-z0-9_-]{1,64}$/.test(raw.mapId)) {
    out.mapId = raw.mapId;
  }
  if (typeof raw.isPrivate === 'boolean') out.isPrivate = raw.isPrivate;
  if (typeof raw.power === 'string' && /^[A-Z_]{1,32}$/.test(raw.power)) {
    out.power = raw.power as Power;
  }
  return out;
}

/** A draft in progress read back from `sessionStorage`: the remembered fields plus its name. */
export function sanitizeStoredDraft(raw: unknown): Partial<NewGameDraft> {
  if (!isRecord(raw)) return {};
  const out: Partial<NewGameDraft> = sanitizeRememberedSettings(raw);
  if (typeof raw.name === 'string') {
    out.name = raw.name.slice(0, MAX_GAME_NAME_LENGTH);
  }
  return out;
}

function readStored(storage: Storage | undefined, key: string): unknown {
  try {
    const text = storage?.getItem(key);
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

function writeStored(
  storage: Storage | undefined,
  key: string,
  value: unknown,
) {
  try {
    if (value === null) storage?.removeItem(key);
    else storage?.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the page works without it.
  }
}

const local = () =>
  typeof window === 'undefined' ? undefined : window.localStorage;
const session = () =>
  typeof window === 'undefined' ? undefined : window.sessionStorage;

/** Where the page starts: a draft in progress, else the last game's settings, else defaults. */
export function initialDraft(
  powers: readonly Power[],
  requestedMapId: string | null,
): NewGameDraft {
  const remembered = sanitizeRememberedSettings(
    readStored(local(), LAST_GAME_SETTINGS_KEY),
  );
  const inProgress = sanitizeStoredDraft(
    readStored(session(), NEW_GAME_DRAFT_KEY),
  );
  const draft = { ...defaultDraft(powers), ...remembered, ...inProgress };
  return requestedMapId ? { ...draft, mapId: requestedMapId } : draft;
}

/** Keeps a draft in progress for this tab. The passcode is never stored. */
export function storeDraftInProgress(draft: NewGameDraft | null) {
  writeStored(
    session(),
    NEW_GAME_DRAFT_KEY,
    draft && { ...draft, passcode: undefined },
  );
}

/** Remembers a created game's settings for next time. */
export function rememberGameSettings(draft: NewGameDraft) {
  const { name: _name, passcode: _passcode, ...settings } = draft;
  writeStored(local(), LAST_GAME_SETTINGS_KEY, settings);
}

/** Forgets the remembered settings and any draft in progress. */
export function forgetGameSettings() {
  writeStored(local(), LAST_GAME_SETTINGS_KEY, null);
  writeStored(session(), NEW_GAME_DRAFT_KEY, null);
}

/** Why the draft cannot be created as it stands, or null. */
export function draftProblem(
  draft: NewGameDraft,
  context: GameOptionContext,
): string | null {
  if (draft.name.trim().length > MAX_GAME_NAME_LENGTH) {
    return `A game name can be at most ${MAX_GAME_NAME_LENGTH} characters.`;
  }
  if (draft.isPrivate && !draft.passcode.trim()) {
    return 'A private game needs a passcode.';
  }
  if (draft.passcode.trim().length > MAX_PASSCODE_LENGTH) {
    return `A passcode can be at most ${MAX_PASSCODE_LENGTH} characters.`;
  }
  if (
    draft.rules.assignment !== 'random' &&
    context.powers.length > 0 &&
    !context.powers.includes(draft.power)
  ) {
    return 'Pick a country to play.';
  }
  return paceProblem(draft.pace) ?? rulesProblem(draft.rules, context);
}

/** The body of `POST /api/games` for a draft (`CreateGameRequest`). */
export function createGameBody(
  draft: NewGameDraft,
  user: AuthUser,
  fallbackName: string,
): CreateGameRequest {
  const passcode = draft.isPrivate ? draft.passcode.trim() : '';
  // In a draw the host picks no country, and Start always waits for a full pool.
  const draws = draft.rules.assignment === 'random';
  return {
    name: draft.name.trim() || fallbackName,
    map_id: draft.mapId || DEFAULT_MAP_ID,
    ...(draws ? {} : { creator_power: draft.power }),
    user_id: user.id,
    display_name: user.displayName,
    is_private: draft.isPrivate,
    passcode: passcode || null,
    clock: paceSettings(draft.pace),
    rules: draws ? { ...draft.rules, start_unlock: 'full' } : draft.rules,
  };
}
