import { useEffect, useRef } from 'react';

type FocusTarget = () => HTMLButtonElement | null | undefined;

interface Handoff {
  from: Element | null;
  to: FocusTarget;
  /** The pressed button has been seen removed or disabled. */
  gone: boolean;
}

/**
 * Moves focus to the control that takes over from a button which removes or disables itself.
 * Call the returned function as the button is pressed, with a getter for its successor. Focus
 * moves once that is on the page and enabled, which may be after a request; if the player has
 * focused something else by then, it stays there.
 */
export function useFocusHandoff(): (target: FocusTarget) => void {
  const pendingRef = useRef<Handoff | null>(null);

  // Every render: any of them may be the one that shows or enables the successor.
  useEffect(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== pending.from) {
      pendingRef.current = null;
      return;
    }
    // An effect left over from before the press can run first, with the button still in place.
    pending.gone ||=
      !pending.from?.isConnected || pending.from.matches(':disabled');
    if (!pending.gone) return;
    const target = pending.to();
    if (!target || target.disabled) return;
    pendingRef.current = null;
    target.focus();
  });

  return (to) => {
    pendingRef.current = { from: document.activeElement, to, gone: false };
  };
}
