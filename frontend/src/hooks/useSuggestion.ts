import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { SuggestionMapMode } from '../components/GameMap';
import { type SuggestionState, suggestionStore } from '../lib/suggestionStore';
import { getAllPowers } from '../map/mapPackStore';
import type {
  GameState,
  Order,
  Power,
  PressMessage,
  TurnHistoryEntry,
  TurnRecord,
} from '../types/diplomacy';
import { isGameOver } from '../utils/gameOver';
import { holdOrder, waiveOrder } from '../utils/orderBuilders';
import { isOrderIncomplete } from '../utils/orderHelpers';
import { formatPowerList, powerShortName } from '../utils/powerHelpers';
import { sameTurn, turnLabel } from '../utils/turnFormat';

export function useSuggestionState(): SuggestionState {
  return useSyncExternalStore(
    suggestionStore.subscribe,
    suggestionStore.getState,
    suggestionStore.getState,
  );
}

/** Whether a message's suggestion is for the turn being played, so it can still be used. */
export function isSuggestionCurrent(
  message: Pick<PressMessage, 'season' | 'year' | 'phase'>,
  game: Pick<GameState, 'season' | 'year' | 'phase'>,
): boolean {
  return sameTurn(message, game);
}

/** The orders of a draft that are finished and can be sent. */
export function finishedOrders(orders: Record<string, Order>): Order[] {
  return Object.values(orders).filter((order) => !isOrderIncomplete(order));
}

function sameOrder(a: Order, b: Order): boolean {
  return (
    a.unit_id === b.unit_id &&
    a.power === b.power &&
    a.unit_type === b.unit_type &&
    a.origin === b.origin &&
    (a.origin_coast ?? null) === (b.origin_coast ?? null) &&
    a.order_type === b.order_type &&
    (a.target ?? null) === (b.target ?? null) &&
    (a.target_coast ?? null) === (b.target_coast ?? null) &&
    (a.aux_unit_origin ?? null) === (b.aux_unit_origin ?? null) &&
    Boolean(a.via_convoy) === Boolean(b.via_convoy)
  );
}

function isImplicitDefault(order: Order): boolean {
  return order.order_type === 'HOLD' || order.order_type === 'WAIVE';
}

function areOrdersEqual(
  a: Record<string, Order>,
  b: Record<string, Order>,
): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const oa = a[k];
    const ob = b[k];
    if (oa && ob) {
      if (!sameOrder(oa, ob)) return false;
    } else if (oa && !isImplicitDefault(oa)) {
      return false;
    } else if (ob && !isImplicitDefault(ob)) {
      return false;
    }
  }
  return true;
}

/** The suggestion on the map, as the game screen draws it. */
export interface SuggestionBoard {
  /** `opening`: a Spring 1901 opening from the order panel, looked at like a received one. */
  mode: 'draft' | 'view' | 'opening';
  /** Said after "Viewing" or "Writing", e.g. "your suggestion to Germany". */
  label: string;
  /** Draft only: "Viewing" while unmodified from a received/sent message, "Writing" once edited. */
  draftHeaderPrefix?: 'Viewing' | 'Writing';
  /** Draft only: false when loaded from a message with no edits yet. */
  hasDraftChanges?: boolean;
  /** Every unit's order as the map should hold it: the suggestion's, and a plain hold otherwise. */
  orders: Record<string, Order>;
  map: SuggestionMapMode;
  /** How many orders the suggestion holds. */
  count: number;
  /** The orders in it for the player's own units, which they could take. */
  mine: Order[];
  /** Draft only: the staged orders in staging order, including incomplete ones. */
  draftOrders: Order[];
  /** Draft only: gives a unit of the thread its suggested order. */
  stage: (order: Order) => void;
  /** View only: the suggestion is for a turn that has passed, drawn on that turn's board. */
  past?: boolean;
}

export interface SuggestionBoardOptions {
  gameState: GameState;
  /** The player's seat, or null where there is no press (a sandbox, a spectator). */
  power: Power | null;
  /** The board is showing something else: Direct-Edit. */
  blocked: boolean;
  /**
   * The past turn the turn selector is on (null for the live turn) and its record once it has
   * arrived. A suggestion for a turn that has passed is drawn on that turn's board, read-only.
   */
  history?: { entry: TurnHistoryEntry | null; turn: TurnRecord | null };
  /** A sandbox, Hypothetical Mode included: no press there, but an opening can still be shown. */
  sandboxMode?: boolean;
}

/**
 * Swaps an order suggestion onto the board, the way a past turn is: while one is being written or
 * looked at, the map holds its orders instead of the player's own, which are left untouched.
 * It ends by itself when the turn resolves, the game is over, or the board is needed for
 * something else. A suggestion for a turn that has passed can still be looked at (#668): it is
 * drawn on that turn's board from the history, while the turn selector is on that turn.
 */
export function useSuggestionBoard({
  gameState,
  power,
  blocked,
  sandboxMode = false,
  history,
}: SuggestionBoardOptions): SuggestionBoard | null {
  const { draft, viewing, opening } = useSuggestionState();
  const turn = turnLabel(gameState);
  const pastEntry = history?.entry ?? null;
  const pastTurn = history?.turn ?? null;
  const pastView = viewing !== null && !isSuggestionCurrent(viewing, gameState);
  // A passed suggestion is shown only on its own turn's board, never on a sandbox's stepped turn.
  const pastActive =
    viewing !== null &&
    pastView &&
    !blocked &&
    pastEntry !== null &&
    !pastEntry.hypothetical &&
    sameTurn(pastEntry, viewing);
  const usable =
    (power !== null || viewing !== null) &&
    !blocked &&
    pastEntry === null &&
    !sandboxMode &&
    !isGameOver(gameState);
  const stale = (draft !== null && draft.turn !== turn) || pastView;
  const openingActive =
    opening !== null &&
    !blocked &&
    pastEntry === null &&
    !isGameOver(gameState) &&
    opening.turn === turn;
  const active =
    pastActive ||
    openingActive ||
    ((draft !== null || viewing !== null) &&
      usable &&
      !stale &&
      !(draft !== null && power === null));

  useEffect(() => {
    if ((draft || viewing || opening) && !active) suggestionStore.clear();
  }, [draft, viewing, opening, active]);
  // Leaving the game screen ends it too.
  useEffect(() => () => suggestionStore.clear(), []);

  // A passed suggestion waits for its turn's record before it is drawn.
  const board = pastActive ? pastTurn : gameState;
  const units = board?.units;
  const phase = board?.phase;
  const builds = board?.builds;
  return useMemo(() => {
    if (!active || !units) return null;
    if (draft && power === null) return null;
    const suggested = opening
      ? opening.orders
      : draft
        ? Object.values(draft.orders)
        : viewing?.orders;
    if (!suggested) return null;
    const members = draft
      ? draft.members.length === 0
        ? [...getAllPowers()]
        : draft.anonymous
          ? [...draft.members]
          : [power as Power, ...draft.members]
      : [];
    const byUnit = new Map(suggested.map((order) => [order.unit_id, order]));
    const orders: Record<string, Order> = {};
    const unitIds = new Set<string>();
    const mine: Order[] = [];
    for (const unit of units) {
      const order = byUnit.get(unit.id);
      const validForPhase =
        phase === 'Retreats'
          ? Boolean(unit.is_dislodged) &&
            (order?.order_type === 'RETREAT' || order?.order_type === 'DISBAND')
          : phase === 'Adjustments'
            ? order?.order_type === 'DISBAND'
            : true;
      // A unit that has moved or gone since (a host's edit) is left out.
      if (order && order.origin === unit.province && validForPhase) {
        orders[unit.id] = order;
        unitIds.add(unit.id);
        if (
          opening ? unit.power === opening.power : power && unit.power === power
        )
          mine.push(order);
      } else {
        orders[unit.id] = holdOrder(unit, false);
      }
    }
    if (phase === 'Adjustments' && builds) {
      for (const [pwrStr, bInfo] of Object.entries(builds)) {
        if (bInfo.count <= 0) continue;
        for (const home of bInfo.homes) {
          const slotId = `BUILD_${pwrStr}_${home}`;
          const order = byUnit.get(slotId);
          if (
            order &&
            order.origin === home &&
            (order.order_type === 'BUILD' || order.order_type === 'WAIVE')
          ) {
            orders[slotId] = order;
            unitIds.add(slotId);
            if (power && pwrStr === power) mine.push(order);
          } else if (draft && members.includes(pwrStr as Power)) {
            orders[slotId] = {
              ...waiveOrder(slotId, pwrStr as Power, home),
              is_explicit: false,
            };
          }
        }
      }
    }
    if (draft) {
      const sourceSender = draft.sourceSender ?? null;
      const isCounter = Boolean(
        draft.sourceMessageId && sourceSender !== power,
      );
      const kindWord = isCounter ? 'counter-suggestion' : 'suggestion';
      const writeLabel =
        draft.members.length === 0
          ? draft.anonymous
            ? `your anonymous public ${kindWord}`
            : `your public ${kindWord}`
          : draft.anonymous
            ? `your anonymous ${kindWord} to ${formatPowerList(draft.members)}`
            : `your ${kindWord} to ${formatPowerList(draft.members)}`;
      const unmodifiedSource = Boolean(
        draft.sourceMessageId &&
          draft.initialOrders &&
          areOrdersEqual(draft.orders, draft.initialOrders),
      );
      const viewLabel =
        sourceSender === null
          ? 'anonymous suggestion'
          : sourceSender === power
            ? 'your suggestion'
            : `${powerShortName(sourceSender)}'s suggestion`;
      return {
        mode: 'draft' as const,
        label: unmodifiedSource ? viewLabel : writeLabel,
        draftHeaderPrefix: unmodifiedSource ? 'Viewing' : 'Writing',
        hasDraftChanges: !unmodifiedSource,
        orders,
        map: { editablePowers: members, unitIds },
        count: unitIds.size,
        mine,
        draftOrders: Object.values(draft.orders).filter((o) =>
          unitIds.has(o.unit_id),
        ),
        stage: (order: Order) => {
          if (!members.includes(order.power)) return;
          if (
            phase === 'Adjustments' &&
            order.order_type === 'HOLD' &&
            !order.unit_id.startsWith('BUILD_')
          ) {
            suggestionStore.removeOrder(order.unit_id);
            return;
          }
          suggestionStore.stageOrder(order);
        },
      };
    }
    if (opening) {
      return {
        mode: 'opening' as const,
        label: opening.name,
        orders,
        map: { editablePowers: null, unitIds },
        count: unitIds.size,
        mine,
        draftOrders: [],
        stage: () => {},
      };
    }
    const sender = viewing?.sender ?? null;
    return {
      mode: 'view' as const,
      label:
        sender === null
          ? 'anonymous suggestion'
          : sender === power
            ? 'your suggestion'
            : `${powerShortName(sender)}'s suggestion`,
      orders,
      map: { editablePowers: null, unitIds },
      count: unitIds.size,
      // A passed turn's orders can no longer be used.
      mine: pastActive ? [] : mine,
      draftOrders: [],
      stage: () => {},
      ...(pastActive ? { past: true } : {}),
    };
  }, [
    active,
    pastActive,
    power,
    draft,
    viewing,
    opening,
    units,
    phase,
    builds,
  ]);
}
