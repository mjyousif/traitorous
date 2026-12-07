import { useCallback, useRef, useState } from 'react';

/** How long a toast stays up, in milliseconds. */
export const TOAST_DURATION_MS = 4500;

/** How long a phase toast stays up unless dismissed: it has more to read and a button. */
export const PHASE_TOAST_DURATION_MS = 10000;

/** What a phase toast shows: what just resolved, the player's part, and a way into the results. */
export interface PhaseToastContent {
  title: string;
  body?: string | null;
  action?: { label: string; onClick: () => void };
}

export interface PhaseToastState extends PhaseToastContent {
  /** Changes with every toast, so a re-shown one restarts its timer and animation. */
  id: number;
}

/**
 * The toasts over the board. `triggerToast(message)` shows the one-line banner: a new message
 * replaces the one showing, and each clears itself after a few seconds unless a newer one has
 * taken its place. A phase toast (`showPhaseToast`) has its own slot, so a phase summary and an
 * error never overwrite each other; it stays up longer and the player can dismiss it.
 */
export function useToast() {
  const [toastBanner, setToastBanner] = useState<string | null>(null);
  const [phaseToast, setPhaseToast] = useState<PhaseToastState | null>(null);
  const nextId = useRef(0);

  const triggerToast = (msg: string) => {
    setToastBanner(msg);
    setTimeout(() => {
      setToastBanner((prev) => (prev === msg ? null : prev));
    }, TOAST_DURATION_MS);
  };

  const showPhaseToast = useCallback(
    (content: PhaseToastContent, durationMs = PHASE_TOAST_DURATION_MS) => {
      nextId.current += 1;
      const id = nextId.current;
      setPhaseToast({ ...content, id });
      setTimeout(() => {
        setPhaseToast((prev) => (prev?.id === id ? null : prev));
      }, durationMs);
    },
    [],
  );

  const dismissPhaseToast = useCallback(() => setPhaseToast(null), []);

  return {
    toastBanner,
    triggerToast,
    phaseToast,
    showPhaseToast,
    dismissPhaseToast,
  };
}
