import type React from 'react';
import { useEffect, useRef } from 'react';

export interface UseDismissableLayerOptions {
  /** Whether the popover/menu is currently open. */
  open: boolean;
  /** Root element containing both the trigger and the floating layer. */
  rootRef: React.RefObject<HTMLElement | null>;
  /** Called on an outside `pointerdown`, an `Escape` keypress, or focus moving outside. */
  onDismiss: () => void;
  /** Optional element (usually the trigger) focused when dismissed via `Escape`. */
  restoreFocusRef?: React.RefObject<HTMLElement | null>;
  /** Register `document` listeners in capture phase. Defaults to `false`. */
  capture?: boolean;
}

/**
 * Hands focus back to a layer's trigger if it is inside the layer. Call it before closing the
 * layer from one of its own items: the item is about to disappear, and a dialog it opens needs
 * somewhere to return focus to.
 */
export function returnFocusToTrigger(
  rootRef: React.RefObject<HTMLElement | null>,
  triggerRef: React.RefObject<HTMLElement | null>,
): void {
  if (rootRef.current?.contains(document.activeElement)) {
    triggerRef.current?.focus();
  }
}

/**
 * Dismisses a floating popover or dropdown on an outside `pointerdown`, on an `Escape`
 * keypress, or once focus moves outside (tabbing past its last item). `Escape` stops
 * propagating and optionally restores focus to the trigger; focus that left is not pulled back.
 */
export function useDismissableLayer({
  open,
  rootRef,
  onDismiss,
  restoreFocusRef,
  capture = false,
}: UseDismissableLayerOptions): void {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        onDismissRef.current();
      }
    };

    // Checked once the code that moved focus has finished: copying a link briefly focuses a hidden
    // text box and must not close the menu.
    const handleFocusIn = () => {
      queueMicrotask(() => {
        const active = document.activeElement;
        if (!active || active === document.body) return;
        if (rootRef.current && !rootRef.current.contains(active)) {
          onDismissRef.current();
        }
      });
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onDismissRef.current();
        restoreFocusRef?.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, capture);
    document.addEventListener('focusin', handleFocusIn, capture);
    document.addEventListener('keydown', handleKeyDown, capture);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, capture);
      document.removeEventListener('focusin', handleFocusIn, capture);
      document.removeEventListener('keydown', handleKeyDown, capture);
    };
  }, [open, capture, rootRef, restoreFocusRef]);
}
