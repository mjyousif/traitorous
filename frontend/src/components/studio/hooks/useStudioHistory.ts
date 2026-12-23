import { useCallback, useRef, useState } from 'react';
import { syncNodeLayerFromEdges } from '../../../utils/studio/planarGraph';
import { createAegeanStarterDraft } from '../../../utils/studio/studioTemplates';
import type {
  MapValidationReport,
  StudioDraft,
} from '../../../utils/studio/studioTypes';

const MAX_HISTORY = 40;
/** Commits with one `coalesceKey` closer together than this share an undo step. */
const COALESCE_MS = 1000;

/** The open draft, its undo history and what has changed since it was saved. */
export function useStudioHistory() {
  const [draft, setDraft] = useState<StudioDraft>(() =>
    createAegeanStarterDraft(),
  );
  const [undoStack, setUndoStack] = useState<StudioDraft[]>([]);
  const [redoStack, setRedoStack] = useState<StudioDraft[]>([]);
  const [dirty, setDirty] = useState(false);
  const [serverReport, setServerReport] = useState<MapValidationReport | null>(
    null,
  );
  // A save compares these to see what happened while it ran: `editRef` counts
  // changes to the draft, `documentRef` counts replacements by another map.
  const editRef = useRef(0);
  const documentRef = useRef(0);
  // The run of same-key commits in progress; anything else ends it.
  const coalesceRef = useRef<{ key: string; at: number } | null>(null);
  const endCoalesce = useCallback(() => {
    coalesceRef.current = null;
  }, []);
  const commitDraft = useCallback(
    (
      updater: (prev: StudioDraft) => StudioDraft,
      options: {
        recordUndo?: boolean;
        syncEdges?: boolean;
        coalesceKey?: string;
      } = {},
    ) => {
      const { recordUndo = true, syncEdges = false, coalesceKey } = options;
      editRef.current += 1;
      const now = Date.now();
      const last = coalesceRef.current;
      const joinsRun =
        coalesceKey !== undefined &&
        last?.key === coalesceKey &&
        now - last.at < COALESCE_MS;
      coalesceRef.current =
        recordUndo && coalesceKey !== undefined
          ? { key: coalesceKey, at: now }
          : null;
      setDraft((prev) => {
        if (joinsRun) setRedoStack([]);
        else if (recordUndo) {
          // StrictMode runs this updater twice; push `prev` only once.
          setUndoStack((stack) =>
            stack.at(-1) === prev
              ? stack
              : [...stack.slice(-(MAX_HISTORY - 1)), prev],
          );
          setRedoStack([]);
        }
        const next = updater(prev);
        if (syncEdges) {
          return {
            ...next,
            nodes: {
              ...next.nodes,
              provinces: syncNodeLayerFromEdges(
                next.nodes.provinces,
                next.edges,
              ),
            },
          };
        }
        return next;
      });
      setDirty(true);
      setServerReport(null);
    },
    [],
  );

  const undo = useCallback(() => {
    endCoalesce();
    editRef.current += 1;
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      setDraft((current) => {
        setRedoStack((r) => [current, ...r.slice(0, MAX_HISTORY - 1)]);
        return previous;
      });
      setDirty(true);
      setServerReport(null);
      return stack.slice(0, -1);
    });
  }, [endCoalesce]);

  const redo = useCallback(() => {
    endCoalesce();
    editRef.current += 1;
    setRedoStack((stack) => {
      if (stack.length === 0) return stack;
      const [next, ...rest] = stack;
      setDraft((current) => {
        setUndoStack((u) => [...u.slice(-(MAX_HISTORY - 1)), current]);
        return next;
      });
      setDirty(true);
      setServerReport(null);
      return rest;
    });
  }, [endCoalesce]);

  /** Replaces the draft with another map, which starts a new history. */
  const openDocument = useCallback(
    (next: StudioDraft) => {
      endCoalesce();
      documentRef.current += 1;
      setDraft(next);
      setUndoStack([]);
      setRedoStack([]);
      setServerReport(null);
    },
    [endCoalesce],
  );

  return {
    draft,
    setDraft,
    commitDraft,
    undo,
    redo,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    openDocument,
    dirty,
    setDirty,
    serverReport,
    setServerReport,
    endCoalesce,
    editRef,
    documentRef,
  };
}
