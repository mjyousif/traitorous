import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import type { Power, TurnHistoryEntry, TurnRecord } from '../types/diplomacy';
import {
  type HistoryActionType,
  sameTurn,
  stepTurn,
} from '../utils/historyHelpers';

interface UseTurnHistoryOptions {
  /** The real game, never a private sandbox copy: the server keeps no shared history for those. */
  gameId: string;
  /** Active private hypothetical branch id, when in Hypothetical Mode. */
  sandboxGameId?: string | null;
  /** Changes whenever the live turn does, which is when a new phase joins the history. */
  liveTurnKey: string;
  /** For a private match this player is not seated in. */
  passcode: string | null;
  /** False in the lobby, where there is no game to look back on. */
  enabled: boolean;
}

interface CombinedHistoryItem {
  entry: TurnHistoryEntry;
  sourceGameId: string;
  sourceIndex: number;
}

export interface TurnHistory {
  entries: TurnHistoryEntry[];
  /** The past turn being looked at, or null for the live turn. */
  viewIndex: number | null;
  /** The record for `viewIndex` once it has arrived. */
  turn: TurnRecord | null;
  /** The entry for `viewIndex`, or null for the live turn. */
  viewedEntry: TurnHistoryEntry | null;
  /** The index within the viewed entry's source game (e.g. 0-based within `sbx_*`). */
  viewedSourceIndex: number | null;
  /** The selected nation filters: only these powers' orders are drawn. Empty draws everyone's. */
  powers: Power[];
  /** The selected movement action filters. Empty draws all movement types. */
  actions: HistoryActionType[];
  select: (index: number | null) => void;
  step: (delta: -1 | 1) => void;
  setPowers: (powers: Power[]) => void;
  setActions: (actions: HistoryActionType[]) => void;
  goLive: () => void;
}

async function fetchJson<T>(
  path: string,
  gameId: string,
  passcode: string | null,
): Promise<T> {
  const res = await apiFetch(path, {
    query: { game_id: gameId },
    passcode,
  });
  if (!res.ok) throw new Error(`Backend returned ${res.status}`);
  return res.json();
}

/**
 * The turn selector's state: the game's resolved phases, which one is being looked at, and its
 * record. Records are cached until the list changes, because a rollback can put a different
 * turn at the same index.
 */
export function useTurnHistory({
  gameId,
  sandboxGameId = null,
  liveTurnKey,
  passcode,
  enabled,
}: UseTurnHistoryOptions): TurnHistory {
  const [items, setItems] = useState<CombinedHistoryItem[]>([]);
  const entries = useMemo(() => items.map((item) => item.entry), [items]);
  const [viewIndex, setViewIndex] = useState<number | null>(null);
  const [turn, setTurn] = useState<TurnRecord | null>(null);
  const [powers, setPowers] = useState<Power[]>([]);
  const [actions, setActions] = useState<HistoryActionType[]>([]);
  const cache = useRef(new Map<number, TurnRecord>());
  // The entry being looked at, so it can be found again in a refetched list.
  const viewedRef = useRef<TurnHistoryEntry | null>(null);

  const select = useCallback(
    (index: number | null) => {
      setViewIndex(index);
      viewedRef.current = index === null ? null : (entries[index] ?? null);
      if (index === null) {
        setPowers([]);
        setActions([]);
        setTurn(null);
      } else {
        const prevPhase =
          viewIndex === null ? null : (entries[viewIndex]?.phase ?? null);
        const nextPhase = entries[index]?.phase ?? null;
        if (prevPhase !== nextPhase) {
          setActions([]);
        }
        const cached = cache.current.get(index);
        if (cached) {
          setTurn(cached);
        }
      }
    },
    [entries, viewIndex],
  );

  const goLive = useCallback(() => select(null), [select]);

  const step = useCallback(
    (delta: -1 | 1) => select(stepTurn(entries, viewIndex, delta)),
    [entries, viewIndex, select],
  );

  // Another game, or coming back from the lobby, always opens on the live turn.
  useEffect(() => {
    setViewIndex(null);
    setPowers([]);
    setActions([]);
    setTurn(null);
    setItems([]);
    viewedRef.current = null;
    cache.current.clear();
  }, [gameId, enabled]);

  useEffect(() => {
    if (!enabled || !gameId) return;
    let cancelled = false;
    const realReq = fetchJson<TurnHistoryEntry[]>('/history', gameId, passcode);
    const sandboxReq = sandboxGameId
      ? fetchJson<TurnHistoryEntry[]>(
          '/history',
          sandboxGameId,
          passcode,
        ).catch(() => [] as TurnHistoryEntry[])
      : Promise.resolve([] as TurnHistoryEntry[]);
    Promise.all([realReq, sandboxReq])
      .then(([realList, sandboxList]) => {
        if (cancelled) return;
        cache.current.clear();
        const combined: CombinedHistoryItem[] = [
          ...realList.map((e, i) => ({
            entry: { ...e, index: i, hypothetical: false },
            sourceGameId: gameId,
            sourceIndex: e.index,
          })),
          ...(sandboxGameId
            ? sandboxList.map((e, i) => ({
                entry: {
                  ...e,
                  index: realList.length + i,
                  hypothetical: true,
                },
                sourceGameId: sandboxGameId,
                sourceIndex: e.index,
              }))
            : []),
        ];
        setItems(combined);
        // Keep looking at the same turn if it is still there (a rollback can move or drop it),
        // and go back to the live turn if it is gone.
        const viewed = viewedRef.current;
        if (viewed) {
          const found = combined.find(
            ({ entry }) =>
              sameTurn(entry, viewed) &&
              Boolean(entry.hypothetical) === Boolean(viewed.hypothetical),
          )?.entry;
          setViewIndex(found ? found.index : null);
          viewedRef.current = found ?? null;
          if (!found) {
            setPowers([]);
            setActions([]);
            setTurn(null);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) console.error('Failed to load turn history:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, gameId, sandboxGameId, liveTurnKey, passcode]);

  useEffect(() => {
    if (viewIndex === null) {
      setTurn(null);
      return;
    }
    const cached = cache.current.get(viewIndex);
    if (cached) {
      setTurn(cached);
      return;
    }
    const item = items[viewIndex];
    if (!item) return;
    let cancelled = false;
    fetchJson<TurnRecord>(
      `/history/${item.sourceIndex}`,
      item.sourceGameId,
      passcode,
    )
      .then((record) => {
        const normalized: TurnRecord = {
          ...record,
          index: viewIndex,
          hypothetical: item.entry.hypothetical,
        };
        cache.current.set(viewIndex, normalized);
        if (!cancelled) setTurn(normalized);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load a past turn:', err);
        setViewIndex(null);
        viewedRef.current = null;
        setTurn(null);
      });
    return () => {
      cancelled = true;
    };
  }, [viewIndex, items, passcode]);

  const activeTurn =
    viewIndex === null ? null : (cache.current.get(viewIndex) ?? turn);

  return {
    entries,
    viewIndex,
    turn: activeTurn,
    viewedEntry: viewIndex === null ? null : (entries[viewIndex] ?? null),
    viewedSourceIndex:
      viewIndex === null ? null : (items[viewIndex]?.sourceIndex ?? null),
    powers,
    actions,
    select,
    step,
    setPowers,
    setActions,
    goLive,
  };
}
