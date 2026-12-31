import { useEffect, useRef } from 'react';
import type {
  StudioHeaderState,
  StudioToolbarStep,
} from '../studioHeaderTypes';

export interface UseStudioHeaderBridgeOptions {
  enabled: boolean;
  onHeaderStateChange?: (state: StudioHeaderState | null) => void;
  activeStep: StudioToolbarStep;
  hasActiveDraft: boolean;
  draftName: string;
  isPublic: boolean;
  dirty: boolean;
  loadingMap: boolean;
  saving: boolean;
  rulesChanged: boolean;
  canUndo: boolean;
  canRedo: boolean;
  clientValid: boolean;
  firstClientError?: string;
  onSelectStep: (step: StudioToolbarStep) => void;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => Promise<void>;
  onPlaytest: () => Promise<void>;
  onOpenLibrary: () => void;
  /** Called when pressing Escape with no open magnetic draw loop. */
  onEscape?: () => void;
}

/**
 * Syncs Map Studio's live step/save/playtest/undo/redo controls with the app top bar,
 * and binds Ctrl/Cmd+Z and Ctrl/Cmd+Y while editing a map.
 */
export function useStudioHeaderBridge(opts: UseStudioHeaderBridgeOptions) {
  const {
    enabled,
    onHeaderStateChange,
    activeStep,
    hasActiveDraft,
    draftName,
    isPublic,
    dirty,
    loadingMap,
    saving,
    rulesChanged,
    canUndo,
    canRedo,
    clientValid,
    firstClientError,
  } = opts;

  const actionsRef = useRef(opts);
  actionsRef.current = opts;

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'Escape') {
        actionsRef.current.onEscape?.();
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        actionsRef.current.onUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        actionsRef.current.onRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);

  useEffect(() => {
    if (!onHeaderStateChange) return;
    onHeaderStateChange({
      activeStep,
      hasActiveDraft,
      draftName,
      isPublic,
      dirty,
      loadingMap,
      saving,
      rulesChanged,
      canUndo,
      canRedo,
      clientValid,
      firstClientError,
      onSelectStep: (step) => actionsRef.current.onSelectStep(step),
      onUndo: () => actionsRef.current.onUndo(),
      onRedo: () => actionsRef.current.onRedo(),
      onSave: () => void actionsRef.current.onSave(),
      onPlaytest: () => void actionsRef.current.onPlaytest(),
      onOpenLibrary: () => actionsRef.current.onOpenLibrary(),
    });
  }, [
    onHeaderStateChange,
    activeStep,
    hasActiveDraft,
    draftName,
    isPublic,
    dirty,
    loadingMap,
    saving,
    rulesChanged,
    canUndo,
    canRedo,
    clientValid,
    firstClientError,
  ]);

  useEffect(() => {
    return () => {
      onHeaderStateChange?.(null);
    };
  }, [onHeaderStateChange]);
}
