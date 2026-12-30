import type { Order, Power, PressMessage } from '../types/diplomacy';

/**
 * A move suggestion the player is writing: orders for units of the thread's members, the
 * player's own included. It is only a draft held here. Nothing in it reaches the server, or
 * the player's real orders, until it is sent as a press message.
 */
export interface SuggestionDraft {
  /** The other powers of the thread it will be sent to. */
  members: Power[];
  /** The turn it was started in, e.g. "Spring 1901 Movement". It ends when the turn does. */
  turn: string;
  /** True for an anonymous one-to-one backchannel, where only recipient units may be staged. */
  anonymous?: boolean;
  /** Set when started from a received/sent press message via "Show on map". */
  sourceMessageId?: string;
  /** The sender of `sourceMessageId`, used for the initial "Viewing [country]'s suggestion" label. */
  sourceSender?: Power | null;
  /** Baseline orders from `sourceMessageId` so we know when the user has made changes. */
  initialOrders?: Record<string, Order>;
  /** The suggested orders, by unit id. */
  orders: Record<string, Order>;
}

/**
 * What move suggestion is on the map: the one being written, or a received one being looked
 * at. Never both. Like `pressStore` it lives outside React, so the Press section (which starts
 * and sends it) and the game screen (which draws it) share it without props through App.
 */
export interface SuggestionState {
  draft: SuggestionDraft | null;
  viewing: PressMessage | null;
  /** A Spring 1901 opening being looked at from the order panel. */
  opening: OpeningPreview | null;
  /** Anonymous suggestion IDs declined locally (no API call, never revealed to sender). */
  dismissedIds: ReadonlySet<string>;
}

/**
 * A book opening previewed on the map. It is only a picture until the player uses it, and then
 * its orders go to the player's own units like any others.
 */
export interface OpeningPreview {
  id: string;
  name: string;
  power: Power;
  /** The turn it was shown in. It ends when the turn does. */
  turn: string;
  orders: Order[];
}

/** Puts the player's own part of a suggestion into their real orders. Resolves to an error text, or null. */
export type SuggestionAdopter = (orders: Order[]) => Promise<string | null>;

/** Gives a power the orders of an opening. Resolves to an error text, or null. */
export type OpeningApplier = (
  power: Power,
  orders: Order[],
) => Promise<string | null>;

const EMPTY: SuggestionState = {
  draft: null,
  viewing: null,
  opening: null,
  dismissedIds: new Set<string>(),
};

let state: SuggestionState = EMPTY;
let adopter: SuggestionAdopter | null = null;
let openingApplier: OpeningApplier | null = null;
const listeners = new Set<() => void>();

function set(next: SuggestionState): void {
  state = next;
  for (const listener of listeners) listener();
}

export const suggestionStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getState(): SuggestionState {
    return state;
  },

  /** Starts writing a suggestion to a thread, optionally pre-populated from a message. */
  startDraft(
    members: Power[],
    turn: string,
    anonymous = false,
    initialOrders: Order[] = [],
    sourceMessageId?: string,
    sourceSender?: Power | null,
  ): void {
    const orders: Record<string, Order> = {};
    for (const order of initialOrders) {
      orders[order.unit_id] = { ...order, is_explicit: true };
    }
    set({
      draft: {
        members: [...members],
        turn,
        orders,
        ...(anonymous ? { anonymous: true } : {}),
        ...(sourceMessageId
          ? {
              sourceMessageId,
              sourceSender: sourceSender ?? null,
              initialOrders: { ...orders },
            }
          : {}),
      },
      viewing: null,
      opening: null,
      dismissedIds: state.dismissedIds,
    });
  },
  /** Adds an order to the draft, or replaces the one its unit had. */
  stageOrder(order: Order): void {
    if (!state.draft) return;
    set({
      ...state,
      draft: {
        ...state.draft,
        orders: {
          ...state.draft.orders,
          [order.unit_id]: { ...order, is_explicit: true },
        },
      },
    });
  },
  removeOrder(unitId: string): void {
    if (!state.draft || !(unitId in state.draft.orders)) return;
    const orders = { ...state.draft.orders };
    delete orders[unitId];
    set({ ...state, draft: { ...state.draft, orders } });
  },
  /** Restores all draft orders back to the original suggestion message's orders. */
  revertDraft(): void {
    if (!state.draft?.initialOrders) return;
    set({
      ...state,
      draft: {
        ...state.draft,
        orders: { ...state.draft.initialOrders },
      },
    });
  },

  /** Shows a received (or sent) suggestion on the map. */
  view(message: PressMessage): void {
    set({
      draft: null,
      viewing: message,
      opening: null,
      dismissedIds: state.dismissedIds,
    });
  },

  /** Shows an opening on the map in place of whatever suggestion was there. */
  previewOpening(opening: OpeningPreview): void {
    set({
      draft: null,
      viewing: null,
      opening,
      dismissedIds: state.dismissedIds,
    });
  },

  /** Locally marks an anonymous suggestion as declined (no network request) and closes it. */
  dismiss(messageId: string): void {
    const next = new Set(state.dismissedIds);
    next.add(messageId);
    set({ draft: null, viewing: null, opening: null, dismissedIds: next });
  },

  /** Ends whatever is on the map: the draft is thrown away. */
  clear(): void {
    if (state.draft || state.viewing || state.opening) {
      set({
        draft: null,
        viewing: null,
        opening: null,
        dismissedIds: state.dismissedIds,
      });
    }
  },

  /** `useMatchActions` registers how orders are taken, since it holds the board. */
  setAdopter(next: SuggestionAdopter | null): void {
    adopter = next;
  },
  async adopt(orders: Order[]): Promise<string | null> {
    if (!adopter) return 'These orders cannot be used right now.';
    return adopter(orders);
  },

  /** `useMatchActions` registers how an opening's orders are sent, too. */
  setOpeningApplier(next: OpeningApplier | null): void {
    openingApplier = next;
  },
  async applyOpening(power: Power, orders: Order[]): Promise<string | null> {
    if (!openingApplier) return 'These orders cannot be used right now.';
    return openingApplier(power, orders);
  },

  /** For tests. */
  reset(): void {
    adopter = null;
    openingApplier = null;
    set(EMPTY);
  },
};
