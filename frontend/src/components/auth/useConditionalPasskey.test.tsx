// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  conditionalPasskeyAvailable,
  signInWithPasskey,
} from '../../lib/passkeys';
import { useConditionalPasskey } from './useConditionalPasskey';

vi.mock('../../lib/passkeys', () => ({
  conditionalPasskeyAvailable: vi.fn(),
  signInWithPasskey: vi.fn(),
}));

const mockedSignIn = vi.mocked(signInWithPasskey);
const user = { id: 'u1', user_id: 'u1', email: 'a@b.eu', displayName: 'X' };

/** A sign-in that stays pending until its signal aborts, like a real autofill request. */
function pendingUntilAborted() {
  mockedSignIn.mockImplementation(
    ({ signal } = {}) =>
      new Promise((resolve) => {
        signal?.addEventListener('abort', () =>
          resolve({ user: null, error: null, cancelled: true }),
        );
      }),
  );
}

describe('useConditionalPasskey', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(conditionalPasskeyAvailable).mockResolvedValue(true);
  });

  it('does nothing while disabled or without conditional UI', async () => {
    const handlers = { onSignedIn: vi.fn(), onError: vi.fn() };
    const { rerender } = renderHook(
      ({ enabled }) => useConditionalPasskey(enabled, handlers),
      { initialProps: { enabled: false } },
    );
    expect(conditionalPasskeyAvailable).not.toHaveBeenCalled();

    vi.mocked(conditionalPasskeyAvailable).mockResolvedValue(false);
    rerender({ enabled: true });
    await waitFor(() => expect(conditionalPasskeyAvailable).toHaveBeenCalled());
    expect(mockedSignIn).not.toHaveBeenCalled();
  });

  it('aborts the pending request when disabled and on unmount', async () => {
    pendingUntilAborted();
    const handlers = { onSignedIn: vi.fn(), onError: vi.fn() };
    const { rerender, unmount } = renderHook(
      ({ enabled }) => useConditionalPasskey(enabled, handlers),
      { initialProps: { enabled: true } },
    );
    await waitFor(() => expect(mockedSignIn).toHaveBeenCalledTimes(1));
    const first = mockedSignIn.mock.calls[0][0]?.signal;
    expect(first?.aborted).toBe(false);

    rerender({ enabled: false });
    expect(first?.aborted).toBe(true);

    rerender({ enabled: true });
    await waitFor(() => expect(mockedSignIn).toHaveBeenCalledTimes(2));
    const second = mockedSignIn.mock.calls[1][0]?.signal;
    unmount();
    expect(second?.aborted).toBe(true);
    expect(handlers.onError).not.toHaveBeenCalled();
  });

  it('lets the caller abort before a modal prompt', async () => {
    pendingUntilAborted();
    const { result } = renderHook(() =>
      useConditionalPasskey(true, { onSignedIn: vi.fn(), onError: vi.fn() }),
    );
    await waitFor(() => expect(mockedSignIn).toHaveBeenCalledTimes(1));
    result.current();
    expect(mockedSignIn.mock.calls[0][0]?.signal?.aborted).toBe(true);
  });

  it('asks again once after an expired challenge', async () => {
    mockedSignIn
      .mockResolvedValueOnce({ user: null, error: 'expired', expired: true })
      .mockResolvedValueOnce({ user, error: null });
    const handlers = { onSignedIn: vi.fn(), onError: vi.fn() };
    renderHook(() => useConditionalPasskey(true, handlers));

    await waitFor(() => expect(handlers.onSignedIn).toHaveBeenCalledWith(user));
    expect(mockedSignIn).toHaveBeenCalledTimes(2);
  });

  it('reports a second expiry instead of looping', async () => {
    mockedSignIn.mockResolvedValue({
      user: null,
      error: 'expired',
      expired: true,
    });
    const handlers = { onSignedIn: vi.fn(), onError: vi.fn() };
    renderHook(() => useConditionalPasskey(true, handlers));

    await waitFor(() =>
      expect(handlers.onError).toHaveBeenCalledWith('expired'),
    );
    expect(mockedSignIn).toHaveBeenCalledTimes(2);
  });
});
