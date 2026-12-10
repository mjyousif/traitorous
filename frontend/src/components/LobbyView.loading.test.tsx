// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { MINE, resetLobbyEnv, setup } from './LobbyView.testkit';

beforeEach(resetLobbyEnv);

const EMPTY_COPY = /haven't joined any campaigns yet/;

/** A fresh load shows neither a signed-out nor a "no games" page before the data is in (#715). */
describe('LobbyView before its data is in', () => {
  it('shows no sign-in page and no lobby until the first auth read is done', () => {
    setup({ user: null, authReady: false });
    expect(screen.getByTestId('lobby-auth-pending')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(screen.queryByTestId('guest-landing')).toBeNull();
    expect(screen.queryByTestId('lobby-hero')).toBeNull();
    expect(screen.queryByTestId('lobby-main-grid')).toBeNull();
    // The footer stays, so the page keeps its shell.
    expect(screen.getByTestId('lobby-footer')).toBeInTheDocument();
  });

  it('shows the sign-in page once the auth read finds nobody', () => {
    setup({ user: null, authReady: true });
    expect(screen.getByTestId('guest-landing')).toBeInTheDocument();
    expect(screen.queryByTestId('lobby-auth-pending')).toBeNull();
  });

  it('holds placeholders, not the new-player layout, while the player’s games first load', () => {
    setup({ loadingGames: true, myGamesLoaded: false });
    expect(screen.queryByTestId('lobby-hero')).toBeNull();
    expect(screen.queryByText(EMPTY_COPY)).toBeNull();
    expect(screen.queryByTestId('guest-landing')).toBeNull();
    expect(screen.getByTestId('hero-placeholder')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(screen.getByTestId('other-games-placeholder')).toBeInTheDocument();
    // The buttons and the public lobbies below do not wait for the player's games.
    expect(screen.getByTestId('lobby-action-row')).toBeInTheDocument();
    expect(screen.getByTestId('game-browser')).toBeInTheDocument();
  });

  it('shows the new-player layout once the list has loaded and is empty', () => {
    setup({ myGamesLoaded: true });
    expect(screen.getByTestId('lobby-hero')).toBeInTheDocument();
    expect(screen.getByText(EMPTY_COPY)).toBeInTheDocument();
    expect(screen.queryByTestId('hero-placeholder')).toBeNull();
  });

  it('keeps the loaded layout through a later refresh', () => {
    setup({ games: [MINE], loadingGames: true, myGamesLoaded: true });
    expect(screen.getByTestId('featured-game-hero')).toBeInTheDocument();
    expect(screen.queryByTestId('hero-placeholder')).toBeNull();
    expect(screen.queryByTestId('other-games-placeholder')).toBeNull();
  });
});
