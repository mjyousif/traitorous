import { describe, expect, it } from 'vitest';
import {
  isLinkableGameId,
  parseGameRoute,
  profilePath,
  urlFor,
} from './gameRoute';

const at = (pathname: string, search = '', hash = '') => ({
  pathname,
  search,
  hash,
});

describe('parseGameRoute', () => {
  it('reads a match link, with or without a trailing slash', () => {
    expect(parseGameRoute(at('/game/mp_a1b2c3'))).toEqual({
      kind: 'game',
      gameId: 'mp_a1b2c3',
    });
    expect(parseGameRoute(at('/game/mp_a1b2c3/'))).toEqual({
      kind: 'game',
      gameId: 'mp_a1b2c3',
    });
  });

  it.each(['solo_123', 'saved_123', 'sbx_123', 'proto_1901'])(
    'treats a link to %s as the lobby',
    (id) => {
      expect(parseGameRoute(at(`/game/${id}`))).toEqual({ kind: 'lobby' });
      expect(isLinkableGameId(id)).toBe(false);
    },
  );

  it('refuses ids with other characters and deeper paths', () => {
    expect(parseGameRoute(at('/game/mp_a-b'))).toEqual({ kind: 'lobby' });
    expect(parseGameRoute(at('/game/mp_a/extra'))).toEqual({ kind: 'lobby' });
    expect(parseGameRoute(at('/game/'))).toEqual({ kind: 'lobby' });
    expect(parseGameRoute(at('/'))).toEqual({ kind: 'lobby' });
  });

  it('keeps ?view=sandbox and #sandbox', () => {
    expect(parseGameRoute(at('/', '?view=sandbox'))).toEqual({
      kind: 'sandbox',
    });
    expect(parseGameRoute(at('/', '', '#sandbox'))).toEqual({
      kind: 'sandbox',
    });
  });

  it('reads /profile and /users/:username routes', () => {
    expect(parseGameRoute(at('/profile'))).toEqual({
      kind: 'profile',
      username: null,
    });
    expect(parseGameRoute(at('/profile/'))).toEqual({
      kind: 'profile',
      username: null,
    });
    expect(parseGameRoute(at('/users/Talleyrand'))).toEqual({
      kind: 'profile',
      username: 'Talleyrand',
    });
    expect(parseGameRoute(at('/users/Von%20Moltke/'))).toEqual({
      kind: 'profile',
      username: 'Von Moltke',
    });
    expect(parseGameRoute(at('/users/'))).toEqual({ kind: 'lobby' });
    expect(parseGameRoute(at('/users/a/b'))).toEqual({ kind: 'lobby' });
  });

  it('reads /settings route', () => {
    expect(parseGameRoute(at('/settings'))).toEqual({ kind: 'settings' });
    expect(parseGameRoute(at('/settings/'))).toEqual({ kind: 'settings' });
    expect(parseGameRoute(at('/settings/extra'))).toEqual({ kind: 'lobby' });
  });

  it('reads /stats route', () => {
    expect(parseGameRoute(at('/stats'))).toEqual({ kind: 'stats' });
    expect(parseGameRoute(at('/stats/'))).toEqual({ kind: 'stats' });
    expect(parseGameRoute(at('/stats/europe_1901'))).toEqual({ kind: 'lobby' });
  });

  it('reads /privacy route', () => {
    expect(parseGameRoute(at('/privacy'))).toEqual({ kind: 'privacy' });
    expect(parseGameRoute(at('/privacy/'))).toEqual({ kind: 'privacy' });
    expect(parseGameRoute(at('/privacy/extra'))).toEqual({ kind: 'lobby' });
  });

  it('reads the new game page, /new', () => {
    expect(parseGameRoute(at('/new'))).toEqual({ kind: 'newGame' });
    expect(parseGameRoute(at('/new/'))).toEqual({ kind: 'newGame' });
    expect(parseGameRoute(at('/new/europe_1901'))).toEqual({ kind: 'lobby' });
  });

  it('reads /terms route', () => {
    expect(parseGameRoute(at('/terms'))).toEqual({ kind: 'terms' });
    expect(parseGameRoute(at('/terms/'))).toEqual({ kind: 'terms' });
    expect(parseGameRoute(at('/terms/extra'))).toEqual({ kind: 'lobby' });
  });

  it('reads /games, /sandboxes, and /join routes', () => {
    expect(parseGameRoute(at('/games'))).toEqual({
      kind: 'lobby',
      tab: 'games',
    });
    expect(parseGameRoute(at('/sandboxes/'))).toEqual({
      kind: 'lobby',
      tab: 'sandboxes',
    });
    expect(parseGameRoute(at('/join'))).toEqual({
      kind: 'lobby',
      tab: 'join',
    });
  });
});

describe('urlFor', () => {
  const lobby = { kind: 'lobby' } as const;
  it('puts a match at its link, profiles at /profile or /users/:username, settings at /settings, and the lobby at /', () => {
    expect(urlFor('multiplayer', 'mp_1', lobby)).toBe('/game/mp_1');
    expect(urlFor('lobby', 'mp_1', lobby)).toBe('/');
    expect(urlFor('lobby', 'mp_1', lobby, null, null, 'games')).toBe('/games');
    expect(urlFor('lobby', 'mp_1', lobby, null, null, 'sandboxes')).toBe(
      '/sandboxes',
    );
    expect(urlFor('lobby', 'mp_1', lobby, null, null, 'join')).toBe('/join');
    expect(urlFor('profile', 'mp_1', lobby, null)).toBe('/profile');
    expect(urlFor('profile', 'mp_1', lobby, 'Von Moltke')).toBe(
      '/users/Von%20Moltke',
    );
    expect(urlFor('settings', 'mp_1', lobby)).toBe('/settings');
    expect(urlFor('stats', 'mp_1', lobby)).toBe('/stats');
    expect(urlFor('privacy', 'mp_1', lobby)).toBe('/privacy');
    expect(urlFor('newGame', 'mp_1', lobby)).toBe('/new');
    expect(urlFor('terms', 'mp_1', lobby)).toBe('/terms');
    expect(profilePath(null)).toBe('/profile');
    expect(profilePath('Talleyrand')).toBe('/users/Talleyrand');
  });

  it('leaves a sandbox opened by ?view=sandbox where it is', () => {
    expect(urlFor('sandbox', 'solo_1', { kind: 'sandbox' })).toBeNull();
    expect(urlFor('sandbox', 'solo_1', { kind: 'game', gameId: 'mp_1' })).toBe(
      '/',
    );
  });
});
