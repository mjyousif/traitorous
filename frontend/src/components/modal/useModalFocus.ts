import type React from 'react';
import { useEffect, useRef, useState } from 'react';

interface OpenModal {
  card: HTMLElement;
  /** Where focus goes on close, best first. */
  returnTo: HTMLElement[];
}

/** Open modals in mount order; the last one holds focus. */
const openModals: OpenModal[] = [];

const FOCUSABLE =
  'a[href], button:enabled, input:enabled, select:enabled, textarea:enabled, summary, [tabindex]';

/** The controls Tab stops at inside `root`, in order. */
export function tabStops(root: HTMLElement): HTMLElement[] {
  const all = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.closest('[inert]') &&
      (el.checkVisibility?.({ visibilityProperty: true }) ?? true),
  );
  // Tab stops once per radio group: at the chosen one, or at any while none is chosen.
  const isRadio = (el: HTMLElement): el is HTMLInputElement =>
    el instanceof HTMLInputElement && el.type === 'radio' && el.name !== '';
  const chosenGroups = new Set(
    all
      .filter((el) => isRadio(el) && el.checked)
      .map((el) => (el as HTMLInputElement).name),
  );
  return all.filter(
    (el) => !isRadio(el) || el.checked || !chosenGroups.has(el.name),
  );
}

function keepTabInside(event: KeyboardEvent) {
  const top = openModals[openModals.length - 1];
  if (event.key !== 'Tab' || !top) return;
  const stops = tabStops(top.card);
  const active = document.activeElement;
  const inside = top.card.contains(active);
  const first = stops[0];
  const last = stops[stops.length - 1];
  const wraps = event.shiftKey
    ? !inside || active === first || active === top.card
    : !inside || active === last;
  if (!wraps && stops.length > 0) return;
  event.preventDefault();
  ((event.shiftKey ? last : first) ?? top.card).focus();
}

function focusedElement(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body
    ? active
    : null;
}

/** Where a dialog returns focus: what had it, then what the dialog that held it would return to. */
function openersOutside(
  card: HTMLElement,
  focused: (HTMLElement | null)[],
): HTMLElement[] {
  const openers = focused.filter((el) => el !== null && !card.contains(el));
  const inherited = openModals
    .filter((modal) => openers.some((el) => modal.card.contains(el)))
    .flatMap((modal) => modal.returnTo);
  return [...(openers as HTMLElement[]), ...inherited];
}

/**
 * Keyboard focus for a dialog: moves it to the card on open (unless a control inside already took
 * it), keeps Tab within the topmost dialog, and on close returns it to what had focus before. A
 * dialog opened from another one falls back to that one's opener, since the two often swap.
 */
export function useModalFocus(): React.RefObject<HTMLDivElement | null> {
  const cardRef = useRef<HTMLDivElement | null>(null);
  // Read while rendering: `autoFocus` inside the card moves focus before any effect runs.
  const [focusedAtOpen] = useState(focusedElement);
  const returnToRef = useRef<HTMLElement[] | null>(null);

  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const active = focusedElement();
    // Worked out once: when StrictMode re-runs the effect, focus is already in the card.
    returnToRef.current ??= openersOutside(card, [active, focusedAtOpen]);
    const entry: OpenModal = { card, returnTo: returnToRef.current };
    if (openModals.length === 0) {
      document.addEventListener('keydown', keepTabInside, true);
    }
    openModals.push(entry);
    if (!card.contains(active)) card.focus();

    return () => {
      openModals.splice(openModals.indexOf(entry), 1);
      if (openModals.length === 0) {
        document.removeEventListener('keydown', keepTabInside, true);
      }
      // Still on the page: StrictMode is re-running the effect. Focus elsewhere: leave it there.
      if (card.isConnected || focusedElement()) return;
      for (const el of entry.returnTo) {
        if (!el.isConnected) continue;
        el.focus();
        if (document.activeElement === el) return;
      }
    };
  }, []);

  return cardRef;
}
