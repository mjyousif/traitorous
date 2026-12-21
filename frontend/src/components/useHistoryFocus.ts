import { useState } from 'react';
import type { Power, TurnHistoryEntry } from '../types/diplomacy';
import type { HistoryHighlightFocus } from './macro/HistoryTurnPanel';

/** Hover/pin highlight state for a past turn, reset whenever the viewed turn or power filter changes. */
export function useHistoryFocus(
  viewingHistory: boolean,
  historyTurn: TurnHistoryEntry | null,
  historyPowers: Power[],
) {
  const [hovered, setHovered] = useState<HistoryHighlightFocus | null>(null);
  const [pinned, setPinned] = useState<HistoryHighlightFocus | null>(null);
  const [prevTurn, setPrevTurn] = useState(historyTurn);
  const [prevPowers, setPrevPowers] = useState(historyPowers);

  if (prevTurn !== historyTurn || prevPowers !== historyPowers) {
    setPrevTurn(historyTurn);
    setPrevPowers(historyPowers);
    setHovered(null);
    setPinned(null);
  }

  return {
    activeHistoryFocus: viewingHistory ? (hovered ?? pinned) : null,
    pinnedHistoryFocus: pinned,
    setHoveredHistoryFocus: setHovered,
    togglePinnedHistoryFocus: (focus: HistoryHighlightFocus) =>
      setPinned((prev) => (prev?.id === focus.id ? null : focus)),
  };
}
