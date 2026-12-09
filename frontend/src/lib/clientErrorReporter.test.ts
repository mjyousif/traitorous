// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installGlobalErrorHandlers,
  reportClientError,
  resetClientErrorReporter,
  routeTemplate,
  sanitizeClientErrorText,
} from './clientErrorReporter';

describe('clientErrorReporter', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    resetClientErrorReporter();
    fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('normalizes paths to parameter-free route templates', () => {
    expect(routeTemplate('/')).toBe('/');
    expect(routeTemplate('/game/mp_abc123')).toBe('/game/:game_id');
    expect(routeTemplate('/users/archduke')).toBe('/users/:username');
    expect(routeTemplate('/studio/classic_v2')).toBe('/studio/:map_id');
    expect(routeTemplate('/privacy')).toBe('/privacy');
    expect(routeTemplate('/unknown/path')).toBe('/_other');
  });

  it('redacts sensitive tokens, ids, emails, and query strings', () => {
    const raw =
      'Error at https://traitoro.us/game/mp_abc123?passcode=xyz ' +
      'user 123e4567-e89b-12d3-a456-426614174000 (bob@example.com) ' +
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig';
    const cleaned = sanitizeClientErrorText(raw, 500);
    expect(cleaned).not.toContain('mp_abc123');
    expect(cleaned).not.toContain('passcode=xyz');
    expect(cleaned).not.toContain('123e4567-e89b-12d3-a456-426614174000');
    expect(cleaned).not.toContain('bob@example.com');
    expect(cleaned).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(cleaned).toContain('[game_id]');
    expect(cleaned).toContain('[id]');
    expect(cleaned).toContain('[email]');
    expect(cleaned).toContain('[token]');
  });

  it('deduplicates repeated reports and caps total per session', () => {
    for (let i = 0; i < 10; i++) {
      reportClientError({
        message: 'Same error',
        source: 'window_error',
      });
    }
    expect(fetchMock).toHaveBeenCalledOnce();

    for (let i = 0; i < 10; i++) {
      reportClientError({
        message: `Distinct error ${i}`,
        source: 'window_error',
      });
    }
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('captures window error and unhandledrejection events', () => {
    const cleanup = installGlobalErrorHandlers();
    try {
      window.dispatchEvent(
        new ErrorEvent('error', {
          error: new Error('Unhandled boom'),
          message: 'Unhandled boom',
        }),
      );

      const rejectionEvent = new Event('unhandledrejection') as Event & {
        reason: unknown;
      };
      rejectionEvent.reason = new Error('Promise failed');
      window.dispatchEvent(rejectionEvent);

      expect(fetchMock).toHaveBeenCalledTimes(2);
      const firstBody = JSON.parse(fetchMock.mock.calls[0][1].body as string);
      const secondBody = JSON.parse(fetchMock.mock.calls[1][1].body as string);
      expect(firstBody.source).toBe('window_error');
      expect(firstBody.message).toBe('Unhandled boom');
      expect(secondBody.source).toBe('unhandled_rejection');
      expect(secondBody.message).toBe('Promise failed');
    } finally {
      cleanup();
    }
  });
});
