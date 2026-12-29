import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from 'react';
import { apiFetch, readErrorDetail } from '../lib/api';
import { suggestionStore } from '../lib/suggestionStore';
import { getPowerMeta } from '../map/mapPackStore';
import type {
  FinalizeResponse,
  GameState,
  Order,
  PhaseTimer,
  Power,
  ProvinceInfo,
  ValidationIssue,
} from '../types/diplomacy';
import { isGameOver } from '../utils/gameOver';
import {
  applyOptimisticOrderWithMeta,
  formatRevertedAdjustmentToast,
} from '../utils/optimisticOrders';
import { turnLabel } from '../utils/timerHelpers';
import { lossesOf, summarizeLosses } from '../utils/unitLosses';
import type { ViewMode } from '../utils/viewMode';

export interface OrderPendingState {
  clearing?: boolean;
  finalizing?: boolean;
  adjudicating?: boolean;
}

export interface MatchActionsOptions {
  viewMode: ViewMode;
  activeGameId: string;
  /** The seat this player holds in a multiplayer match. */
  lockedPower: Power | null;
  gameState: GameState | null;
  provinces?: Record<string, ProvinceInfo>;
  playerPower: Power;
  /** The host's Direct-Edit, on and in this game. */
  directEditActive: boolean;
  /** From `useSandboxSession`. */
  sandboxMode: boolean;
  sandboxGameId: string | null;
  draftGameId: string;
  requireRealBoard: (action: string) => boolean;
  setHypotheticalMatchTimer: Dispatch<SetStateAction<PhaseTimer | null>>;
  triggerToast: (msg: string) => void;
  setSelectedUnitId: Dispatch<SetStateAction<string | null>>;
  /** From `useGameSession`. */
  applyServerState: (st: GameState) => void;
  beginOptimisticOrder?: (gameId: string, order: Order) => number | null;
  settleOptimisticOrder?: (seq: number | null, serverState?: GameState) => void;
  clearPendingOrders?: () => void;
  fetchGamesList: () => Promise<void>;
}

/**
 * What a player does in a match: send an order, confirm every order, finalize (through the
 * Sanity Check modal when the orders have problems) and unlock again, resolve the turn, and
 * the turn clock's buttons. Orders update optimistically on the client while the server
 * validates, persists, and returns the authoritative board.
 */
export function useMatchActions({
  viewMode,
  activeGameId,
  lockedPower,
  gameState,
  provinces = {},
  playerPower,
  directEditActive,
  sandboxMode,
  sandboxGameId,
  draftGameId,
  requireRealBoard,
  setHypotheticalMatchTimer,
  triggerToast,
  setSelectedUnitId,
  applyServerState,
  beginOptimisticOrder,
  settleOptimisticOrder,
  clearPendingOrders,
  fetchGamesList,
}: MatchActionsOptions) {
  // Sanity Check Modal State
  const [sanityModalOpen, setSanityModalOpen] = useState<boolean>(false);
  const [sanityModalIssues, setSanityModalIssues] = useState<ValidationIssue[]>(
    [],
  );
  // The check belongs to the board it was asked on: it closes when the player leaves, and an
  // answer that arrives afterwards does not open it.
  const boardKey = `${viewMode}:${activeGameId}`;
  const boardKeyRef = useRef(boardKey);
  boardKeyRef.current = boardKey;
  useEffect(() => setSanityModalOpen(false), [boardKey]);
  const [clearingOrders, setClearingOrders] = useState<boolean>(false);
  const [finalizing, setFinalizing] = useState<boolean>(false);
  const [adjudicating, setAdjudicating] = useState<boolean>(false);

  const inFlightOrdersRef = useRef<
    Set<{ gameId: string; promise: Promise<boolean> }>
  >(new Set());

  const awaitPendingOrders = async (targetGameId: string): Promise<boolean> => {
    while (true) {
      const pending = Array.from(inFlightOrdersRef.current).filter(
        (entry) => entry.gameId === targetGameId,
      );
      if (pending.length === 0) return true;
      const results = await Promise.all(pending.map((entry) => entry.promise));
      if (results.some((ok) => !ok)) {
        return false;
      }
    }
  };

  const handleUpdateOrder = (order: Order) => {
    // In multiplayer mode without Sandbox Pre-Move active, only allow ordering own power's units
    if (
      viewMode === 'multiplayer' &&
      lockedPower &&
      !sandboxMode &&
      !directEditActive &&
      order.power !== lockedPower
    ) {
      triggerToast('Enter Hypothetical Mode to try orders for other powers.');
      return Promise.resolve();
    }
    const targetGameId = draftGameId;
    if (gameState) {
      const { reverted } = applyOptimisticOrderWithMeta(gameState, order);
      if (reverted.length > 0) {
        const msg = formatRevertedAdjustmentToast(
          reverted,
          provinces,
          getPowerMeta(reverted[0].power).shortName,
        );
        if (msg) triggerToast(msg);
      }
    }
    const optimisticSeq = beginOptimisticOrder?.(targetGameId, order) ?? null;
    const orderPromise: Promise<boolean> = (async () => {
      try {
        const res = await apiFetch('/order', {
          method: 'POST',
          query: { game_id: targetGameId },
          json: {
            order,
            turn: gameState ? turnLabel(gameState) : undefined,
          },
        });
        if (res.ok) {
          const st: GameState = await res.json();
          if (settleOptimisticOrder) {
            settleOptimisticOrder(optimisticSeq, st);
          } else {
            applyServerState(st);
          }
          return true;
        }
        settleOptimisticOrder?.(optimisticSeq);
        triggerToast(
          await readErrorDetail(res, 'That order was not accepted.'),
        );
        return false;
      } catch (e) {
        settleOptimisticOrder?.(optimisticSeq);
        console.error(e);
        triggerToast('Could not save that order. Please try again.');
        return false;
      }
    })();

    const entry = { gameId: targetGameId, promise: orderPromise };
    inFlightOrdersRef.current.add(entry);
    return orderPromise
      .finally(() => {
        inFlightOrdersRef.current.delete(entry);
      })
      .then(() => undefined);
  };

  const submitOrderBatch = async (
    targetGameId: string,
    power: Power,
    orders: Order[],
    successToast: string,
  ): Promise<string | null> => {
    if (!gameState) return 'There are no orders here.';
    try {
      const res = await apiFetch('/orders/batch', {
        method: 'POST',
        query: { game_id: targetGameId },
        json: { power, orders, turn: turnLabel(gameState) },
      });
      if (!res.ok) {
        return readErrorDetail(res, 'Those orders were not accepted.');
      }
      clearPendingOrders?.();
      applyServerState(await res.json());
      setSelectedUnitId(null);
      triggerToast(successToast);
      return null;
    } catch (e) {
      console.error(e);
      return 'Those orders could not be sent.';
    }
  };

  // Taking a move suggestion from press: the player's own part of it replaces those units'
  // orders in one all-or-nothing batch. The Press section reaches this through the store.
  const adoptOrders = async (orders: Order[]): Promise<string | null> => {
    if (!gameState || !lockedPower || orders.length === 0) {
      return 'There are no orders here for your units.';
    }
    if (!requireRealBoard('use suggested orders'))
      return 'Leave Hypothetical Mode first.';
    return submitOrderBatch(
      activeGameId,
      lockedPower,
      orders,
      `Suggested orders copied to ${orders.length} of your units. Review them, then finalize.`,
    );
  };
  const adoptRef = useRef(adoptOrders);
  adoptRef.current = adoptOrders;
  useEffect(() => {
    suggestionStore.setAdopter((orders) => adoptRef.current(orders));
    return () => suggestionStore.setAdopter(null);
  }, []);

  // Using a Spring 1901 opening from the order panel: its orders replace those units' orders in
  // one batch, on the board being played (a sandbox's own copy included). Nothing is finalized.
  const applyOpening = async (
    power: Power,
    orders: Order[],
  ): Promise<string | null> => {
    if (!gameState || orders.length === 0) return 'There are no orders here.';
    return submitOrderBatch(
      draftGameId,
      power,
      orders,
      'Opening orders filled in. Review them, then finalize.',
    );
  };
  const applyOpeningRef = useRef(applyOpening);
  applyOpeningRef.current = applyOpening;
  useEffect(() => {
    suggestionStore.setOpeningApplier((power, orders) =>
      applyOpeningRef.current(power, orders),
    );
    return () => suggestionStore.setOpeningApplier(null);
  }, []);

  const clearingRef = useRef(false);
  const handleClearAllOrders = async () => {
    if (!gameState || clearingRef.current) return;
    clearingRef.current = true;
    setClearingOrders(true);
    try {
      const res = await apiFetch('/orders/clear-all', {
        method: 'POST',
        query: { game_id: draftGameId },
        json: { power: playerPower },
      });
      if (res.ok) {
        const st: GameState = await res.json();
        clearPendingOrders?.();
        applyServerState(st);
        setSelectedUnitId(null);
        triggerToast(
          `Cleared all orders for ${getPowerMeta(playerPower).shortName}.`,
        );
      } else {
        triggerToast(
          await readErrorDetail(res, 'Orders could not be cleared.'),
        );
      }
    } catch (e) {
      console.error(e);
      triggerToast('Could not clear your orders. Please try again.');
    } finally {
      clearingRef.current = false;
      setClearingOrders(false);
    }
  };

  const finalizingRef = useRef(false);
  const handleFinalizeClick = async (force = false) => {
    if (!gameState || finalizingRef.current) return;
    if (!requireRealBoard('finalize your real orders')) return;
    finalizingRef.current = true;
    setFinalizing(true);
    try {
      const ordersOk = await awaitPendingOrders(activeGameId);
      if (!ordersOk) return;
      const res = await apiFetch('/finalize', {
        method: 'POST',
        query: { game_id: activeGameId },
        json: {
          power: playerPower,
          force,
          turn: turnLabel(gameState),
        },
      });
      if (res.ok) {
        const data: FinalizeResponse = await res.json();
        applyServerState(data.state);
        if (data.requires_confirmation) {
          if (boardKeyRef.current !== boardKey) return;
          setSanityModalIssues(data.issues);
          setSanityModalOpen(true);
        } else {
          setSanityModalOpen(false);
          // Finalizing last resolves the turn, so this reply may carry what it cost.
          const lost =
            turnLabel(data.state) !== turnLabel(gameState)
              ? summarizeLosses(
                  lossesOf(data.state.unit_losses, playerPower),
                  provinces,
                )
              : '';
          triggerToast(
            lost ||
              `${getPowerMeta(playerPower).name} orders locked & finalized!`,
          );
          fetchGamesList();
        }
      } else {
        // The clock can resolve the phase while the request is on its way.
        setSanityModalOpen(false);
        triggerToast(
          await readErrorDetail(res, 'Could not finalize your orders.'),
        );
      }
    } catch (e) {
      console.error(e);
      triggerToast('Could not finalize your orders. Please try again.');
    } finally {
      finalizingRef.current = false;
      setFinalizing(false);
    }
  };

  const handleUnfinalizeClick = async () => {
    if (!gameState || finalizingRef.current) return;
    if (!requireRealBoard('unlock your real orders')) return;
    finalizingRef.current = true;
    setFinalizing(true);
    try {
      const res = await apiFetch('/unfinalize', {
        method: 'POST',
        query: { game_id: activeGameId },
        json: { power: playerPower },
      });
      if (res.ok) {
        const st: GameState = await res.json();
        applyServerState(st);
        triggerToast('Orders unlocked for editing.');
        fetchGamesList();
      } else {
        triggerToast(
          await readErrorDetail(res, 'Could not unlock your orders.'),
        );
      }
    } catch (e) {
      console.error(e);
      triggerToast('Could not unlock your orders. Please try again.');
    } finally {
      finalizingRef.current = false;
      setFinalizing(false);
    }
  };

  const postTimerAction = async (
    action: 'start' | 'vote' | 'extend' | 'pause' | 'ready',
    body: Record<string, unknown> = {},
  ) => {
    try {
      const res = await apiFetch(
        `/games/${encodeURIComponent(activeGameId)}/timer/${action}`,
        {
          method: 'POST',
          json: body,
        },
      );
      if (!res.ok) {
        triggerToast(
          await readErrorDetail(res, 'The clock did not accept that.'),
        );
        return;
      }
      const st: GameState = await res.json();
      if (sandboxGameId) {
        setHypotheticalMatchTimer(st.timer ?? null);
      } else {
        applyServerState(st);
      }
    } catch (e) {
      console.error(e);
      triggerToast('Could not reach the clock. Please try again.');
    }
  };

  // A double-click must not resolve two phases: the second click waits for the first, and the
  // server refuses a turn that has already resolved.
  const adjudicatingRef = useRef(false);
  const handleAdjudicateTurn = async () => {
    if (!gameState || adjudicatingRef.current) return;
    if (!sandboxMode && !requireRealBoard('resolve the real turn')) return;
    adjudicatingRef.current = true;
    setAdjudicating(true);
    try {
      const targetGameId = sandboxMode ? draftGameId : activeGameId;
      const ordersOk = await awaitPendingOrders(targetGameId);
      if (!ordersOk) return;
      const res = await apiFetch('/adjudicate', {
        method: 'POST',
        query: {
          game_id: targetGameId,
          turn: turnLabel(gameState),
        },
      });
      if (res.ok) {
        const st: GameState = await res.json();
        applyServerState(st);
        setSelectedUnitId(null);
        triggerToast(
          st.winner
            ? `${getPowerMeta(st.winner).name} has won the game!`
            : isGameOver(st)
              ? 'The game ended in a draw.'
              : sandboxGameId
                ? `Hypothetical turn stepped to ${st.season} ${st.year} (${st.phase} Phase).`
                : `Turn resolved! Now in ${st.season} ${st.year} (${st.phase} Phase).`,
        );
        if (!sandboxGameId) {
          fetchGamesList();
        }
      } else {
        triggerToast(await readErrorDetail(res, 'Could not resolve the turn.'));
      }
    } catch (e) {
      console.error(e);
      triggerToast('Could not resolve the turn. Please try again.');
    } finally {
      adjudicatingRef.current = false;
      setAdjudicating(false);
    }
  };

  const orderPending: OrderPendingState = {
    clearing: clearingOrders,
    finalizing,
    adjudicating,
  };

  return {
    sanityModalOpen,
    setSanityModalOpen,
    sanityModalIssues,
    orderPending,
    handleUpdateOrder,
    handleClearAllOrders,
    handleFinalizeClick,
    handleUnfinalizeClick,
    postTimerAction,
    handleAdjudicateTurn,
  };
}
