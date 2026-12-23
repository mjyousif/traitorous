import { useEffect, useLayoutEffect, useRef } from 'react';
import type { LobbyHomeTab } from '../components/header/LobbyNavTabs';
import { currentGameRoute } from '../utils/gameRoute';

// The lobby scrolls in its own box, which the browser does not restore on Back.
let saved: { tab: LobbyHomeTab; top: number } | null = null;
let returning = false;
window.addEventListener('popstate', () => {
  returning = currentGameRoute().kind === 'lobby';
});

/**
 * Props for the lobby's scrolling box. It returns to where it was when the browser's
 * Back or Forward brings the lobby back, and starts at the top otherwise.
 */
export function useLobbyScroll(tab: LobbyHomeTab) {
  const ref = useRef<HTMLDivElement>(null);
  const target = useRef(returning ? saved : null);
  const followed = useRef(false);

  useEffect(() => {
    returning = false;
    return () => {
      returning = false;
    };
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wanted = target.current;
    if (wanted?.tab !== tab) {
      if (followed.current) target.current = null;
      el.scrollTop = 0;
      return;
    }
    followed.current = true;
    // The list may still be loading, so try again as it grows, until the player takes over.
    const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    const observer = new MutationObserver(() => follow());
    const stop = () => {
      observer.disconnect();
      for (const type of inputs) el.removeEventListener(type, stop);
    };
    const follow = () => {
      el.scrollTop = wanted.top;
      if (el.scrollTop >= wanted.top) stop();
    };
    for (const type of inputs) el.addEventListener(type, stop);
    observer.observe(el, { childList: true, subtree: true });
    follow();
    return stop;
  }, [tab]);

  return {
    ref,
    onScroll: () => {
      saved = { tab, top: ref.current?.scrollTop ?? 0 };
    },
  };
}
