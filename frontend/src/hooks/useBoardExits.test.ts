// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { signOutUser } from '../lib/supabase';
import type { AuthUser, MultiplayerGameSummary } from '../types/diplomacy';
import { type BoardExitsOptions, useBoardExits } from './useBoardExits';

vi.mock('../lib/supabase', () => ({ signOutUser: vi.fn(async () => {}) }));

const ME: AuthUser = { id: 'me', email: 'me@test.com', displayName: 'Me' };

function options(dirtyOk: boolean): BoardExitsOptions {
  return {
    viewMode: 'multiplayer',
    setViewMode: vi.fn(),
    authUser: ME,
    triggerToast: vi.fn(),
    seats: {
      rememberCurrentGame: vi.fn(),
      clearPreviousGame: vi.fn(),
      handleJoinOrEnterMultiplayerGame: vi.fn(async () => {}),
      previousGame: null,
    } as unknown as BoardExitsOptions['seats'],
    clearSession: vi.fn(),
    confirmIfDirty: vi.fn(async () => dirtyOk),
    confirm: vi.fn(async () => true),
    closeAdminTools: vi.fn(),
    goLive: vi.fn(),
    clearLastHypotheticalBranch: vi.fn(),
    handleLoadScenario: vi.fn(async () => {}),
    fetchGamesList: vi.fn(),
  };
}

describe('useBoardExits', () => {
  it('goes back to the lobby keeping the seat, and says so', async () => {
    const opts = options(true);
    const { result } = renderHook(() => useBoardExits(opts));
    await expect(result.current.handleBackToLobby()).resolves.toBe(true);
    expect(opts.seats.rememberCurrentGame).toHaveBeenCalled();
    expect(opts.setViewMode).toHaveBeenCalledWith('lobby');
    expect(opts.fetchGamesList).toHaveBeenCalled();
  });

  it('signs out of a match back to the lobby, forgetting the previous game and clearing session state', async () => {
    const opts = options(true);
    const { result } = renderHook(() => useBoardExits(opts));
    await result.current.handleSignOut();
    expect(opts.seats.clearPreviousGame).toHaveBeenCalled();
    expect(opts.clearLastHypotheticalBranch).toHaveBeenCalled();
    expect(opts.clearSession).toHaveBeenCalled();
    expect(opts.setViewMode).toHaveBeenCalledWith('lobby');
    expect(opts.triggerToast).toHaveBeenCalledWith(
      'Signed out — now in Guest Mode.',
    );
  });

  it('exits a sandbox view to the lobby when signing out', async () => {
    const opts = { ...options(true), viewMode: 'sandbox' as const };
    const { result } = renderHook(() => useBoardExits(opts));
    await result.current.handleSignOut();
    expect(opts.clearSession).toHaveBeenCalled();
    expect(opts.setViewMode).toHaveBeenCalledWith('lobby');
  });

  it('goes back to the lobby once the account is deleted, clearing session state, and says so', async () => {
    const opts = options(true);
    const { result } = renderHook(() => useBoardExits(opts));
    await result.current.handleAccountDeleted();
    expect(opts.seats.clearPreviousGame).toHaveBeenCalled();
    expect(opts.clearLastHypotheticalBranch).toHaveBeenCalled();
    expect(opts.clearSession).toHaveBeenCalled();
    expect(opts.setViewMode).toHaveBeenCalledWith('lobby');
    expect(opts.triggerToast).toHaveBeenCalledWith(
      'Your account has been deleted.',
    );
  });

  it('stays on the board when staged edits are kept', async () => {
    const opts = options(false);
    const { result } = renderHook(() => useBoardExits(opts));
    await expect(result.current.handleBackToLobby()).resolves.toBe(false);
    expect(opts.setViewMode).not.toHaveBeenCalled();
  });

  it('stays signed in when staged edits are kept', async () => {
    vi.mocked(signOutUser).mockClear();
    const opts = options(false);
    const { result } = renderHook(() => useBoardExits(opts));
    await result.current.handleSignOut();
    expect(opts.confirmIfDirty).toHaveBeenCalledWith('sign out');
    expect(signOutUser).not.toHaveBeenCalled();
    expect(opts.closeAdminTools).not.toHaveBeenCalled();
    expect(opts.clearSession).not.toHaveBeenCalled();
    expect(opts.setViewMode).not.toHaveBeenCalled();
  });

  it('switches games into the seat the player holds', async () => {
    const opts = options(true);
    const { result } = renderHook(() => useBoardExits(opts));
    await result.current.guardedSwitchToGame({
      game_id: 'mp_2',
      participants: { ITALY: { power: 'ITALY', user_id: 'me' } },
    } as unknown as MultiplayerGameSummary);
    expect(opts.closeAdminTools).toHaveBeenCalled();
    expect(opts.seats.handleJoinOrEnterMultiplayerGame).toHaveBeenCalledWith(
      'mp_2',
      'ITALY',
    );
    expect(result.current.guardedReturnToPreviousGame).toBeUndefined();
  });
});
