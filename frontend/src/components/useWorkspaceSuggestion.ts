import { useEffect, useRef } from 'react';
import { declineSuggestion, sendSuggestionDraft } from '../hooks/usePress';
import {
  type SuggestionBoard,
  useSuggestionBoard,
} from '../hooks/useSuggestion';
import type { TurnHistory } from '../hooks/useTurnHistory';
import { suggestionStore } from '../lib/suggestionStore';
import type {
  GameState,
  Power,
  TurnHistoryEntry,
  TurnRecord,
} from '../types/diplomacy';
import { adminTurnIndex, realTurnIndex } from '../utils/historyHelpers';
import { turnLabel } from '../utils/timerHelpers';
import type { SuggestionDraftSidebarData } from './macro/SuggestionDraftSidebar';
import type { PastTurnOpener } from './tools/press/PressSuggestionCard';

export interface WorkspaceSuggestionOptions {
  gameState: GameState;
  /** The player's seat where the match has press; null otherwise. */
  power: Power | null;
  directEditActive: boolean;
  sandboxMode: boolean;
  turnHistory: TurnHistory;
  viewedEntry: TurnHistoryEntry | null;
  historyTurn: TurnRecord | null;
  rightSidebarCollapsed: boolean;
  setRightSidebarCollapsed: (collapsed: boolean) => void;
  /** Clears the selected unit whenever a suggestion opens or switches to a different message. */
  onClearSelection?: () => void;
}

export interface WorkspaceSuggestion {
  suggestion: SuggestionBoard | null;
  /** A received suggestion or an opening has the board, read-only. */
  suggestionView: boolean;
  /** What the order sidebar's history view draws: nothing while a passed suggestion is shown. */
  sidebarHistoryTurn: TurnRecord | null;
  /** The board the locked order sidebar lists: a passed suggestion's turn, or the live one. */
  sidebarBoard: GameState;
  /** The order sidebar's lock bar: what is shown instead of the live turn, and the way back. */
  lockLabel: string | null;
  onReturnToLive: () => void;
  /** Opens a passed suggestion's turn from Press; absent while Edit Board has the board. */
  pastTurns?: PastTurnOpener;
  /** Draft payload for `MacroSidebar` when composing a press suggestion. */
  suggestionDraft?: SuggestionDraftSidebarData;
}

/**
 * The game screen's side of a move suggestion: the board it is drawn on, the order sidebar's
 * lock bar, and opening a passed suggestion on its own turn from the turn selector (#668).
 */
export function useWorkspaceSuggestion({
  gameState,
  power,
  pressGameId,
  directEditActive,
  sandboxMode,
  turnHistory,
  viewedEntry,
  historyTurn,
  rightSidebarCollapsed,
  setRightSidebarCollapsed,
  onClearSelection,
}: WorkspaceSuggestionOptions & {
  pressGameId?: string | null;
}): WorkspaceSuggestion {
  const suggestion = useSuggestionBoard({
    gameState,
    power,
    blocked: directEditActive,
    sandboxMode,
    history: { entry: viewedEntry, turn: historyTurn },
  });
  const past = suggestion?.past === true;
  const isLiveAnonView =
    suggestion?.mode === 'view' &&
    !past &&
    power !== null &&
    historyTurn === null;
  // Starting a draft or viewing a live anonymous suggestion opens the order sidebar.
  const prevModeRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const mode = isLiveAnonView ? 'anon-view' : suggestion?.mode;
    if (
      (mode === 'draft' || mode === 'anon-view') &&
      prevModeRef.current !== mode &&
      rightSidebarCollapsed
    ) {
      setRightSidebarCollapsed(false);
    }
    prevModeRef.current = mode;
  }, [
    isLiveAnonView,
    suggestion?.mode,
    rightSidebarCollapsed,
    setRightSidebarCollapsed,
  ]);

  // Clear any leftover live-board selection whenever a suggestion opens or changes.
  const storeState = suggestionStore.getState();
  const suggestionKey = suggestion
    ? `${suggestion.mode}:${storeState.draft?.sourceMessageId ?? storeState.viewing?.id ?? suggestion.label}`
    : null;
  const prevKeyRef = useRef<string | null>(null);
  const onClearSelectionRef = useRef(onClearSelection);
  onClearSelectionRef.current = onClearSelection;
  useEffect(() => {
    if (suggestionKey && suggestionKey !== prevKeyRef.current) {
      onClearSelectionRef.current?.();
    }
    prevKeyRef.current = suggestionKey;
  }, [suggestionKey]);

  const { entries, goLive, select } = turnHistory;
  return {
    suggestion,
    suggestionView:
      suggestion !== null && suggestion.mode !== 'draft' && !isLiveAnonView,
    sidebarHistoryTurn: past ? null : historyTurn,
    sidebarBoard:
      past && historyTurn && suggestion
        ? {
            ...gameState,
            units: historyTurn.units,
            orders: suggestion.orders,
            ownership: historyTurn.ownership,
            issues: [],
            season: historyTurn.season,
            year: historyTurn.year,
            phase: historyTurn.phase,
            builds: historyTurn.builds ?? null,
            retreats: historyTurn.retreats ?? null,
            unit_options: undefined,
          }
        : gameState,
    lockLabel:
      past && viewedEntry
        ? `${suggestion?.label}, ${turnLabel(viewedEntry)}`
        : viewedEntry
          ? turnLabel(viewedEntry)
          : suggestion?.mode === 'view'
            ? suggestion.label
            : null,
    onReturnToLive: past
      ? () => {
          suggestionStore.clear();
          goLive();
        }
      : viewedEntry
        ? goLive
        : suggestionStore.clear,
    pastTurns: directEditActive
      ? undefined
      : {
          has: (message) => realTurnIndex(entries, message) !== null,
          show: (message) => select(realTurnIndex(entries, message)),
          hasAdmin: (message) => adminTurnIndex(entries, message) !== null,
          showAdmin: (message) => {
            suggestionStore.clear();
            const idx = adminTurnIndex(entries, message);
            if (idx !== null && turnHistory.viewedSourceIndex === idx) {
              goLive();
            } else {
              select(idx);
            }
          },
          isAdminOpen: (message) => {
            const idx = adminTurnIndex(entries, message);
            return idx !== null && turnHistory.viewedSourceIndex === idx;
          },
        },
    suggestionDraft:
      isLiveAnonView && suggestion && power
        ? {
            readOnly: true,
            label: suggestion.label,
            headerPrefix: 'Viewing',
            hasChanges: false,
            editablePowers: [power],
            orders: suggestion.mine,
            boardOrders: suggestion.orders,
            onStageOrder: () => {},
            onRemoveOrder: () => {},
            onDiscard: suggestionStore.clear,
            onAcceptOrders:
              suggestion.mine.length > 0
                ? () => suggestionStore.adopt(suggestion.mine)
                : undefined,
            onDeclineOrders: storeState.viewing?.id
              ? async () => {
                  const id = storeState.viewing?.id;
                  if (id) suggestionStore.dismiss(id);
                }
              : undefined,
            isCounterSuggestion: false,
            isOwnSuggestionUpdate: false,
          }
        : suggestion?.mode === 'draft' && historyTurn === null
          ? {
              label: suggestion.label,
              headerPrefix: suggestion.draftHeaderPrefix,
              hasChanges: suggestion.hasDraftChanges,
              editablePowers: suggestion.map.editablePowers ?? [],
              orders: suggestion.draftOrders,
              boardOrders: suggestion.orders,
              onStageOrder: suggestion.stage,
              onRemoveOrder: suggestionStore.removeOrder,
              onDiscard: suggestionStore.clear,
              onSend:
                pressGameId && power
                  ? () => sendSuggestionDraft(pressGameId, power)
                  : undefined,
              onAcceptOrders:
                power &&
                !suggestion.hasDraftChanges &&
                storeState.draft?.sourceSender !== power &&
                suggestion.draftOrders.some((o) => o.power === power)
                  ? () =>
                      suggestionStore.adopt(
                        suggestion.draftOrders.filter((o) => o.power === power),
                      )
                  : undefined,
              onDeclineOrders:
                pressGameId &&
                power &&
                !suggestion.hasDraftChanges &&
                storeState.draft?.sourceMessageId &&
                storeState.draft.sourceSender !== power
                  ? async () => {
                      const id = storeState.draft?.sourceMessageId;
                      if (!id) return;
                      if (
                        storeState.draft?.anonymous ||
                        storeState.draft?.sourceSender === null
                      ) {
                        suggestionStore.dismiss(id);
                        return;
                      }
                      await declineSuggestion(pressGameId, power, id);
                    }
                  : undefined,
              isCounterSuggestion: Boolean(
                storeState.draft?.sourceMessageId &&
                  storeState.draft.sourceSender !== power,
              ),
              isOwnSuggestionUpdate: Boolean(
                power &&
                  storeState.draft?.sourceMessageId &&
                  storeState.draft.sourceSender === power,
              ),
              onRevertDraft: suggestionStore.revertDraft,
            }
          : undefined,
  };
}
