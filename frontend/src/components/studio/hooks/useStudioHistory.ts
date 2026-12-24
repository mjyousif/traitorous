import { useCallback, useState } from 'react';
import type { StudioDraft } from '../../../utils/studio/studioTypes';

const MAX_HISTORY = 40;

export function useStudioHistory(
  setDraft: React.Dispatch<React.SetStateAction<StudioDraft>>,
  onMutated: () => void,
) {
  const [undoStack, setUndoStack] = useState<StudioDraft[]>([]);
  const [redoStack, setRedoStack] = useState<StudioDraft[]>([]);

  const pushUndoSnapshot = useCallback((snapshot: StudioDraft) => {
    setUndoStack((stack) => [...stack.slice(-(MAX_HISTORY - 1)), snapshot]);
    setRedoStack([]);
  }, []);

  const clearHistory = useCallback(() => {
    setUndoStack([]);
    setRedoStack([]);
  }, []);

  const undo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      setDraft((current) => {
        setRedoStack((r) => [current, ...r.slice(0, MAX_HISTORY - 1)]);
        return previous;
      });
      onMutated();
      return stack.slice(0, -1);
    });
  }, [onMutated, setDraft]);

  const redo = useCallback(() => {
    setRedoStack((stack) => {
      if (stack.length === 0) return stack;
      const [next, ...rest] = stack;
      setDraft((current) => {
        setUndoStack((u) => [...u.slice(-(MAX_HISTORY - 1)), current]);
        return next;
      });
      onMutated();
      return rest;
    });
  }, [onMutated, setDraft]);

  return {
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    pushUndoSnapshot,
    clearHistory,
    undo,
    redo,
  };
}
