import { useEffect, useRef } from 'react';
import { sendSuggestionDraft } from '../hooks/usePress';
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
import { realTurnIndex } from '../utils/historyHelpers';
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
  // Starting a draft opens the order sidebar, where it is listed.
  const prevModeRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const mode = suggestion?.mode;
    if (
      mode === 'draft' &&
      prevModeRef.current !== 'draft' &&
      rightSidebarCollapsed
    ) {
      setRightSidebarCollapsed(false);
    }
    prevModeRef.current = mode;
  }, [suggestion?.mode, rightSidebarCollapsed, setRightSidebarCollapsed]);

  const past = suggestion?.past === true;
  const { entries, goLive, select } = turnHistory;
  return {
    suggestion,
    suggestionView: suggestion !== null && suggestion.mode !== 'draft',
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
        },
    suggestionDraft:
      suggestion?.mode === 'draft' && historyTurn === null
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
          }
        : undefined,
  };
}
