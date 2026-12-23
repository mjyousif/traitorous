import type { Power, PressFeed, PressMessage } from '../types/diplomacy';
import {
  loadReadMarks,
  mergeMessages,
  saveReadMarks,
} from '../utils/pressHelpers';

/** An unsent message, which belongs to the conversation it was written in. */
export interface PressDraft {
  text: string;
  /** The mask it was written under, so coming back to it never signs an anonymous message. */
  anonymous: boolean;
  /** Why it could not be sent, until it is edited. */
  error: string | null;
}

/**
 * The press of the match on screen, for the seat the player holds. It lives outside React so
 * the game socket can add to it and the Press section, the collapsed rail and the phone's top
 * bar can all read it, without threading it through every component between them.
 *
 * A spectator (watching with no seat) holds the match with `power` null: the server sends them
 * the public box alone, with `power` null on the feed and on socket pushes too.
 */
export interface PressState {
  /** The match the press belongs to, or null when there is none (lobby, sandbox). */
  gameId: string | null;
  /** The seat it is read from; null with a `gameId` is a spectator. */
  power: Power | null;
  /** When the current holder took `power`'s seat, so inherited messages count as unread. */
  seatJoinedAt: string | null;
  messages: PressMessage[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  /** How far the player has read each channel (local + server merged monotonically). */
  lastRead: Record<string, number>;
  /** The highest per-channel read cursor confirmed by the server. */
  serverLastRead: Record<string, number>;
  /**
   * The countries the next message goes to privately; empty is the public box. It is here
   * because they are picked on the Diplomatic Standing rows, outside the Press section.
   */
  recipients: Power[];
  /** Whether the mask is on, for a conversation with no draft of its own. */
  anonymous: boolean;
  /**
   * Unsent messages by conversation. They are here so that they outlive the Press section,
   * which unmounts when the sidebar collapses or the layout changes.
   */
  drafts: Record<string, PressDraft>;
  /** Whether the game socket is up. While it is down the press is polled. */
  socketOpen: boolean;
}

const EMPTY: PressState = {
  gameId: null,
  power: null,
  seatJoinedAt: null,
  messages: [],
  status: 'idle',
  lastRead: {},
  serverLastRead: {},
  recipients: [],
  anonymous: false,
  drafts: {},
  socketOpen: false,
};

let state: PressState = EMPTY;
const listeners = new Set<() => void>();

/** Told about messages that arrive after the first read, with the seat they were read for. */
export type IncomingPressListener = (
  messages: PressMessage[],
  power: Power | null,
) => void;
const incomingListeners = new Set<IncomingPressListener>();

function set(next: PressState): void {
  state = next;
  for (const listener of listeners) listener();
}

function inScope(gameId: string, power: Power | null): boolean {
  return state.gameId === gameId && state.power === power;
}

function mergeReadMarks(
  current: Record<string, number>,
  incoming?: Record<string, number> | null,
): Record<string, number> {
  if (!incoming) return current;
  let next: Record<string, number> | null = null;
  for (const [channel, seq] of Object.entries(incoming)) {
    if (
      typeof seq === 'number' &&
      Number.isFinite(seq) &&
      seq > (current[channel] ?? 0)
    ) {
      if (!next) next = { ...current };
      next[channel] = seq;
    }
  }
  return next ?? current;
}

/** The drafts with one conversation's replaced, or dropped once there is nothing in it. */
function withDraft(channel: string, draft: PressDraft) {
  const drafts = { ...state.drafts };
  if (draft.text || draft.error) drafts[channel] = draft;
  else delete drafts[channel];
  return drafts;
}

export const pressStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getState(): PressState {
    return state;
  },
  /**
   * Hears each message added to a feed that has finished its first read, once: never the
   * first read itself, a message already held, or press for a match or seat not on screen.
   */
  subscribeIncoming(listener: IncomingPressListener): () => void {
    incomingListeners.add(listener);
    return () => {
      incomingListeners.delete(listener);
    };
  },

  /**
   * Starts showing a match's press for a seat, or for a spectator with `power` null. Another
   * match or seat starts from empty.
   */
  open(
    gameId: string,
    power: Power | null,
    seatJoinedAt: string | null = null,
  ): void {
    if (inScope(gameId, power)) {
      if (state.seatJoinedAt !== seatJoinedAt) {
        set({ ...state, seatJoinedAt });
      }
      return;
    }
    set({
      ...EMPTY,
      gameId,
      power,
      seatJoinedAt,
      status: 'loading',
      lastRead: loadReadMarks(gameId, power),
      socketOpen: state.socketOpen,
    });
  },
  setSeatJoinedAt(
    gameId: string,
    power: Power | null,
    seatJoinedAt: string | null,
  ): void {
    if (inScope(gameId, power) && state.seatJoinedAt !== seatJoinedAt) {
      set({ ...state, seatJoinedAt });
    }
  },
  close(): void {
    if (state.gameId === null) return;
    set({ ...EMPTY, socketOpen: state.socketOpen });
  },

  /**
   * A whole feed from `GET /api/press` replaces what is held.
   */
  setFeed(gameId: string, feed: PressFeed): void {
    if (!inScope(gameId, feed.power)) return;
    const messages = [...feed.messages].sort((a, b) => a.seq - b.seq);
    const serverLastRead = mergeReadMarks(state.serverLastRead, feed.last_read);
    const lastRead = mergeReadMarks(state.lastRead, feed.last_read);
    if (lastRead !== state.lastRead) {
      saveReadMarks(gameId, feed.power, lastRead);
    }
    set({
      ...state,
      messages,
      status: 'ready',
      lastRead,
      serverLastRead,
    });
  },
  /** Merges server-confirmed read cursors without echoing them back to the server. */
  syncReadMarks(
    gameId: string,
    power: Power | null,
    incoming?: Record<string, number> | null,
  ): void {
    if (!inScope(gameId, power) || !incoming) return;
    const serverLastRead = mergeReadMarks(state.serverLastRead, incoming);
    const lastRead = mergeReadMarks(state.lastRead, incoming);
    if (lastRead !== state.lastRead) {
      saveReadMarks(gameId, power, lastRead);
    }
    if (
      lastRead !== state.lastRead ||
      serverLastRead !== state.serverLastRead
    ) {
      set({ ...state, lastRead, serverLastRead });
    }
  },
  /** New messages, from the socket, a poll or the player's own post. */
  addMessages(
    gameId: string,
    power: Power | null,
    messages: PressMessage[],
  ): void {
    if (!inScope(gameId, power)) return;
    const wasReady = state.status === 'ready';
    const held = new Set(state.messages.map((m) => m.id));
    const merged = mergeMessages(state.messages, messages);
    if (merged === state.messages) return;
    set({ ...state, messages: merged });
    if (!wasReady || incomingListeners.size === 0) return;
    const fresh = messages.filter((m) => !held.has(m.id));
    if (fresh.length === 0) return;
    for (const listener of incomingListeners) listener(fresh, power);
  },
  setError(gameId: string, power: Power | null): void {
    if (inScope(gameId, power) && state.status === 'loading') {
      set({ ...state, status: 'error' });
    }
  },

  /** Marks a channel read up to a message. Reading never goes backwards. */
  markRead(channel: string, seq: number): void {
    if (state.gameId === null) return;
    if ((state.lastRead[channel] ?? 0) >= seq) return;
    const lastRead = { ...state.lastRead, [channel]: seq };
    saveReadMarks(state.gameId, state.power, lastRead);
    set({ ...state, lastRead });
  },

  setRecipients(recipients: Power[]): void {
    if (state.power === null) return;
    set({ ...state, recipients: recipients.filter((p) => p !== state.power) });
  },
  /** Adds a country to the next message's recipients, or takes it off. */
  toggleRecipient(power: Power): void {
    pressStore.setRecipients(
      state.recipients.includes(power)
        ? state.recipients.filter((p) => p !== power)
        : [...state.recipients, power],
    );
  },

  /** Writes a conversation's draft. The mask it is under stays on once it is sent or emptied. */
  setDraft(channel: string, text: string): void {
    if (state.power === null) return;
    const anonymous = state.drafts[channel]?.anonymous ?? state.anonymous;
    set({
      ...state,
      anonymous,
      drafts: withDraft(channel, { text, anonymous, error: null }),
    });
  },
  /** Puts the mask on or off for the open conversation, and the ones with no draft. */
  setAnonymous(channel: string, anonymous: boolean): void {
    if (state.power === null) return;
    const text = state.drafts[channel]?.text ?? '';
    set({
      ...state,
      anonymous,
      drafts: withDraft(channel, { text, anonymous, error: null }),
    });
  },
  /**
   * Gives a refused message back to the conversation it was written in, with the reason. Text
   * written there since is kept instead. Nothing happens once another match or seat is open.
   */
  failDraft(
    gameId: string,
    power: Power,
    channel: string,
    draft: PressDraft,
  ): void {
    if (!inScope(gameId, power)) return;
    const current = state.drafts[channel];
    const next = current?.text ? { ...current, error: draft.error } : draft;
    set({ ...state, drafts: withDraft(channel, next) });
  },

  setSocketOpen(open: boolean): void {
    if (state.socketOpen !== open) set({ ...state, socketOpen: open });
  },

  /** For tests. */
  reset(): void {
    set(EMPTY);
  },
};
