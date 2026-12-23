// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../types/diplomacy';
import { useAuthSession } from './useAuthSession';

type Listener = (user: AuthUser | null) => void;
type RecoveryListener = () => void;

const supabase = vi.hoisted(() => ({
  getInitialAuthUser: vi.fn(),
  subscribeToAuthChanges: vi.fn(),
}));
vi.mock('../lib/supabase', () => supabase);
const profile = vi.hoisted(() => ({ loadOwnDisplayName: vi.fn() }));
vi.mock('../lib/portraits', () => profile);

const ALICE: AuthUser = {
  id: 'user-alice',
  email: 'alice@example.test',
  displayName: 'Alice',
};
const BOB: AuthUser = {
  id: 'user-bob',
  email: 'bob@example.test',
  displayName: 'Bob',
};

let listeners: Set<Listener>;
let recoveryListeners: Set<RecoveryListener>;
let unsubscribe: () => void;

beforeEach(() => {
  listeners = new Set();
  recoveryListeners = new Set();
  unsubscribe = vi.fn();
  profile.loadOwnDisplayName.mockReset();
  profile.loadOwnDisplayName.mockResolvedValue(null);
  supabase.getInitialAuthUser.mockReset();
  supabase.getInitialAuthUser.mockResolvedValue(null);
  supabase.subscribeToAuthChanges.mockReset();
  supabase.subscribeToAuthChanges.mockImplementation(
    (cb: Listener, onRecovery?: RecoveryListener) => {
      listeners.add(cb);
      if (onRecovery) recoveryListeners.add(onRecovery);
      return () => {
        listeners.delete(cb);
        if (onRecovery) recoveryListeners.delete(onRecovery);
        unsubscribe();
      };
    },
  );
});

const emit = (user: AuthUser | null) => {
  for (const cb of listeners) cb(user);
};

describe('useAuthSession: the signed-in user', () => {
  it('starts signed out and loads the saved session once', async () => {
    supabase.getInitialAuthUser.mockResolvedValue(ALICE);
    const { result, rerender } = renderHook(() => useAuthSession());
    expect(result.current.authUser).toBeNull();

    await waitFor(() => expect(result.current.authUser).toEqual(ALICE));
    rerender();
    expect(supabase.getInitialAuthUser).toHaveBeenCalledTimes(1);
    expect(supabase.subscribeToAuthChanges).toHaveBeenCalledTimes(1);
  });

  it('stays signed out when there is no saved session', async () => {
    const { result } = renderHook(() => useAuthSession());
    await waitFor(() => expect(supabase.getInitialAuthUser).toHaveBeenCalled());
    expect(result.current.authUser).toBeNull();
  });

  it('follows sign-in and sign-out after the page loads', async () => {
    const { result } = renderHook(() => useAuthSession());
    await waitFor(() => expect(listeners.size).toBe(1));

    act(() => emit(BOB));
    expect(result.current.authUser).toEqual(BOB);
    act(() => emit(null));
    expect(result.current.authUser).toBeNull();
  });

  it('shows the stored username when the session has another, and keeps it', async () => {
    profile.loadOwnDisplayName.mockResolvedValue('Bob 2');
    const { result } = renderHook(() => useAuthSession());
    await waitFor(() => expect(listeners.size).toBe(1));

    act(() => emit(BOB));
    await waitFor(() =>
      expect(result.current.authUser?.displayName).toBe('Bob 2'),
    );
    expect(result.current.authUser?.needsUsernameSetup).toBe(false);

    act(() => emit({ ...BOB }));
    expect(result.current.authUser?.displayName).toBe('Bob 2');
    expect(profile.loadOwnDisplayName).toHaveBeenCalledTimes(1);

    // A rename replaces it.
    profile.loadOwnDisplayName.mockResolvedValue('Robert');
    act(() => result.current.setAuthUser({ ...BOB, displayName: 'Robert' }));
    expect(result.current.authUser?.displayName).toBe('Robert');
  });

  it('asks for a username when the chosen one was taken at sign-up', async () => {
    profile.loadOwnDisplayName.mockResolvedValue('Envoy 4821');
    supabase.getInitialAuthUser.mockResolvedValue(ALICE);
    const { result } = renderHook(() => useAuthSession());
    await waitFor(() =>
      expect(result.current.authUser?.needsUsernameSetup).toBe(true),
    );
    expect(result.current.authUser?.displayName).toBe('Envoy 4821');
  });

  it('stops listening on unmount', async () => {
    const { unmount } = renderHook(() => useAuthSession());
    await waitFor(() => expect(listeners.size).toBe(1));
    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
  });

  it('lets the sign-in modal set the user directly', () => {
    const { result } = renderHook(() => useAuthSession());
    act(() => result.current.setAuthUser(ALICE));
    expect(result.current.authUser).toEqual(ALICE);
  });

  it('preserves needsUsernameSetup on setAuthUser for inline onboarding', () => {
    const { result } = renderHook(() => useAuthSession());
    act(() =>
      result.current.setAuthUser({
        ...ALICE,
        displayName: 'Envoy',
        needsUsernameSetup: true,
      }),
    );
    expect(result.current.authUser?.needsUsernameSetup).toBe(true);
  });
});

describe('useAuthSession: the sign-in modal', () => {
  it('starts closed on the sign-in tab with no reason', () => {
    const { result } = renderHook(() => useAuthSession());
    expect(result.current.authModalOpen).toBe(false);
    expect(result.current.authModalTab).toBe('signin');
    expect(result.current.authModalReason).toBeNull();
  });

  it('opens with a reason on the tab asked for', () => {
    const { result } = renderHook(() => useAuthSession());
    act(() =>
      result.current.openAuthPrompt(
        'Please sign in to create a multiplayer game.',
        'signup',
      ),
    );
    expect(result.current.authModalOpen).toBe(true);
    expect(result.current.authModalTab).toBe('signup');
    expect(result.current.authModalReason).toBe(
      'Please sign in to create a multiplayer game.',
    );
  });

  it('opens on the sign-in tab with no banner by default', () => {
    const { result } = renderHook(() => useAuthSession());
    act(() => result.current.openAuthPrompt('Earlier reason', 'signup'));
    act(() => result.current.setAuthModalOpen(false));
    act(() => result.current.openAuthPrompt());
    expect(result.current.authModalOpen).toBe(true);
    expect(result.current.authModalTab).toBe('signin');
    expect(result.current.authModalReason).toBeNull();
  });

  it('treats an empty reason as no reason', () => {
    const { result } = renderHook(() => useAuthSession());
    act(() => result.current.openAuthPrompt(''));
    expect(result.current.authModalReason).toBeNull();
  });

  it('closes', () => {
    const { result } = renderHook(() => useAuthSession());
    act(() => result.current.openAuthPrompt());
    act(() => result.current.setAuthModalOpen(false));
    expect(result.current.authModalOpen).toBe(false);
  });

  it('opens and closes password recovery when PASSWORD_RECOVERY fires', async () => {
    const { result } = renderHook(() => useAuthSession());
    await waitFor(() => expect(recoveryListeners.size).toBe(1));
    expect(result.current.passwordRecoveryOpen).toBe(false);

    act(() => {
      for (const cb of recoveryListeners) cb();
    });
    expect(result.current.passwordRecoveryOpen).toBe(true);

    act(() => result.current.closePasswordRecovery());
    expect(result.current.passwordRecoveryOpen).toBe(false);
  });
});
