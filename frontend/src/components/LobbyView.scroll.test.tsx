// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetLobbyEnv, setup } from './LobbyView.testkit';

// jsdom lays nothing out, so give elements a scroll position that stays put.
const tops = new WeakMap<Element, number>();
beforeEach(() => {
  resetLobbyEnv();
  Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
    configurable: true,
    get() {
      return tops.get(this) ?? 0;
    },
    set(value: number) {
      tops.set(this, value);
    },
  });
});
afterEach(() => {
  delete (HTMLElement.prototype as { scrollTop?: number }).scrollTop;
});

const lobby = () =>
  screen.getByTestId('games-tab-panel').parentElement as HTMLElement;

function scrollAndLeave(top: number) {
  setup();
  lobby().scrollTop = top;
  fireEvent.scroll(lobby());
  cleanup();
}

function browserBack(path: string) {
  window.history.replaceState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

describe('LobbyView scroll position', () => {
  it('returns to where it was when Back brings the lobby back', () => {
    scrollAndLeave(1398);
    browserBack('/games');
    setup();
    expect(lobby().scrollTop).toBe(1398);
  });

  it('starts at the top on a fresh visit', () => {
    scrollAndLeave(1398);
    browserBack('/stats');
    setup();
    expect(lobby().scrollTop).toBe(0);
  });
});
